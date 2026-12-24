import { and } from "@prisma/orm-postgres/orm-client";
import { orm, type Orm } from "@/lib/prisma";
import { isLiveTradingEnabled } from "@/lib/env";
import { istDateString } from "@/lib/ist";
import { readDailyCounter } from "@/lib/rate-limit";

/**
 * Server-side risk gates. EVERY order (paper AND live) passes through all
 * applicable checks before reaching an adapter. Results are stored on the
 * order row (riskChecksJson) and audited.
 *
 * Selling something you already hold can only REDUCE risk, so the kill switch
 * and the value / exposure / loss limits never trap a user in a position. The
 * order-count limit and the live master switch still apply to exits.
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
  estimatedCharges: number; // indicative charges, part of the cash a BUY needs
  grossExposureNow: number;
  availableCash: number;
  availableQty: number; // units of this symbol currently held (long only)
  /** Strategies and webhooks: the kill switch stops these completely. */
  automated?: boolean;
  /** LIVE only: today's realised P&L as reported by the broker. */
  brokerDayPnl?: number;
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/**
 * Pass the transaction client as `db` when the result decides whether a row is
 * created: the reads must see the same state the insert will commit against.
 */
export async function runRiskChecks(
  input: RiskCheckInput,
  db: Orm = orm
): Promise<RiskCheckResult> {
  const checks: RiskCheckResult["checks"] = [];
  const settings = await db.RiskSetting.where({ userId: input.userId }).first();
  const maxOrderValue = settings?.maxOrderValue ?? 100000;
  const maxExposure = settings?.maxGrossExposure ?? 500000;
  const dailyLossLimit = settings?.dailyLossLimit ?? 50000;
  const maxOrdersPerDay = settings?.maxOrdersPerDay ?? 50;

  const estimatedValue = input.refPrice * input.quantity;
  const isExit = input.side === "SELL" && input.quantity <= input.availableQty;
  const exitNote = " (not applied: this sell only reduces an existing position)";

  // 1. Global user kill switch
  const killSwitchAllows = !input.userKillSwitch || (isExit && !input.automated);
  checks.push({
    name: "kill_switch",
    ok: killSwitchAllows,
    detail: !input.userKillSwitch
      ? "off"
      : killSwitchAllows
        ? "ON — selling an existing position is still allowed"
        : "User kill switch is ON — only manual sells of positions you already hold are allowed",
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
    ok: isExit || estimatedValue <= maxOrderValue,
    detail: `estimated ${inr(estimatedValue)} vs limit ${inr(maxOrderValue)}${isExit ? exitNote : ""}`,
  });

  // 4. Max gross exposure (post-trade)
  const postExposure = input.grossExposureNow + (input.side === "BUY" ? estimatedValue : 0);
  checks.push({
    name: "max_gross_exposure",
    ok: isExit || postExposure <= maxExposure,
    detail: `post-trade ${inr(postExposure)} vs limit ${inr(maxExposure)}${isExit ? exitNote : ""}`,
  });

  // 5. Daily loss limit: realised P&L booked today (from fills) minus today's charges.
  // Paper and live are separate books. Live P&L comes from the broker, because
  // our own ledger does not carry the cost basis of live positions.
  // Day boundary is IST midnight — the trading calendar's timezone — not the host's.
  let dayPnl = input.brokerDayPnl ?? 0;
  if (input.mode === "PAPER") {
    const dayStart = new Date(`${istDateString()}T00:00:00+05:30`);
    // Paper fills only: the mode lives on the order, so include it and filter.
    const dayFills = await db.Fill.where((m) => and(m.userId.eq(input.userId), m.at.gte(dayStart)))
      .include("order")
      .all();
    dayPnl = dayFills
      .filter((f) => f.order.mode === "PAPER")
      .reduce((a, f) => a + f.realizedPnl - f.charges, 0);
  }
  checks.push({
    name: "daily_loss_limit",
    ok: isExit || dayPnl > -dailyLossLimit,
    detail: `today's net realised P&L ${inr(dayPnl)} against ${inr(dailyLossLimit)} loss limit${isExit ? exitNote : ""}`,
  });

  // 6. Max orders per day
  const ordersToday = await readDailyCounter(input.userId, "ORDER", db);
  checks.push({
    name: "max_orders_per_day",
    ok: ordersToday < maxOrdersPerDay,
    detail: `${ordersToday}/${maxOrdersPerDay} orders placed today`,
  });

  // 7. Funds / position sanity (long-only: you cannot sell what you do not hold)
  // Values are already net of resting (non-terminal) orders.
  if (input.side === "BUY") {
    const needed = estimatedValue + input.estimatedCharges;
    checks.push({
      name: "sufficient_funds",
      ok: input.availableCash >= needed,
      detail: `needs ${inr(needed)} including charges, available ${inr(input.availableCash)} (net of open buy orders)`,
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
