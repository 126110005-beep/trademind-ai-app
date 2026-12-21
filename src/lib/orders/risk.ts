import { prisma } from "@/lib/prisma";
import { isLiveTradingEnabled } from "@/lib/env";
import { istDateString } from "@/lib/ist";
import { readDailyCounter } from "@/lib/rate-limit";
import type { SessionUser } from "@/lib/auth/session";

/**
 * Server-side risk gates. EVERY order (paper AND live) passes through all
 * applicable checks before reaching an adapter. Results are stored on the
 * order row (riskChecksJson) and audited.
 */
export interface RiskCheckResult {
  ok: boolean;
  checks: { name: string; ok: boolean; detail: string }[];
  reason?: string;
}

export interface RiskCheckInput {
  userId: string;
  userKillSwitch: boolean;
  mode: "PAPER" | "LIVE";
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  orderType: "MARKET" | "LIMIT";
  limitPrice?: number;
  refPrice: number; // last known price (limit price for LIMIT orders)
  grossExposureNow: number;
  availableCash: number;
  availableQty: number; // units of this symbol currently held (long only)
}

export async function runRiskChecks(input: RiskCheckInput): Promise<RiskCheckResult> {
  const checks: RiskCheckResult["checks"] = [];
  const settings = await prisma.riskSetting.findUnique({ where: { userId: input.userId } });
  const maxOrderValue = settings?.maxOrderValue ?? 100000;
  const maxExposure = settings?.maxGrossExposure ?? 500000;
  const dailyLossLimit = settings?.dailyLossLimit ?? 50000;
  const maxOrdersPerDay = settings?.maxOrdersPerDay ?? 50;

  const estimatedValue = input.refPrice * input.quantity;

  // 1. Global user kill switch
  checks.push({
    name: "kill_switch",
    ok: !input.userKillSwitch,
    detail: input.userKillSwitch ? "User kill switch is ON — all order placement blocked" : "off",
  });

  // 2. Live trading master switch
  if (input.mode === "LIVE") {
    const enabled = isLiveTradingEnabled();
    checks.push({
      name: "live_trading_enabled",
      ok: enabled,
      detail: enabled ? "enabled" : "LIVE_TRADING_ENABLED=false — live orders are disabled platform-wide",
    });
  }

  // 3. Max order value
  checks.push({
    name: "max_order_value",
    ok: estimatedValue <= maxOrderValue,
    detail: `estimated ₹${Math.round(estimatedValue).toLocaleString("en-IN")} vs limit ₹${maxOrderValue.toLocaleString("en-IN")}`,
  });

  // 4. Max gross exposure (post-trade)
  const postExposure =
    input.grossExposureNow + (input.side === "BUY" ? estimatedValue : 0);
  checks.push({
    name: "max_gross_exposure",
    ok: postExposure <= maxExposure,
    detail: `post-trade ₹${Math.round(postExposure).toLocaleString("en-IN")} vs limit ₹${maxExposure.toLocaleString("en-IN")}`,
  });

  // 5. Daily loss limit: realised P&L booked today (from fills) minus today's charges.
  // Day boundary is IST midnight — the trading calendar's timezone — not the host's.
  const dayStart = new Date(`${istDateString()}T00:00:00+05:30`);
  const dayFills = await prisma.fill.findMany({
    where: { userId: input.userId, at: { gte: dayStart } },
    select: { realizedPnl: true, charges: true },
  });
  const dayPnl = dayFills.reduce((a, f) => a + f.realizedPnl - f.charges, 0);
  checks.push({
    name: "daily_loss_limit",
    ok: dayPnl > -dailyLossLimit,
    detail: `today's net realised P&L ₹${Math.round(dayPnl).toLocaleString("en-IN")} against ₹${dailyLossLimit.toLocaleString("en-IN")} loss limit`,
  });

  // 6. Max orders per day
  const ordersToday = await readDailyCounter(input.userId, "ORDER");
  checks.push({
    name: "max_orders_per_day",
    ok: ordersToday < maxOrdersPerDay,
    detail: `${ordersToday}/${maxOrdersPerDay} orders placed today`,
  });

  // 7. Funds / position sanity (long-only: you cannot sell what you do not hold)
  // Values are already net of resting (non-terminal) orders.
  if (input.side === "BUY") {
    checks.push({
      name: "sufficient_funds",
      ok: input.availableCash >= estimatedValue,
      detail: `available ₹${Math.round(input.availableCash).toLocaleString("en-IN")} (net of open buy orders)`,
    });
  } else {
    checks.push({
      name: "sufficient_holdings",
      ok: input.quantity <= input.availableQty,
      detail: `selling ${input.quantity} vs holding ${input.availableQty} (net of open sell orders)`,
    });
  }

  const failed = checks.filter((c) => !c.ok);
  return {
    ok: failed.length === 0,
    checks,
    reason: failed.length ? failed.map((f) => `${f.name}: ${f.detail}`).join("; ") : undefined,
  };
}
