import type { SavedStrategy, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/log";
import { getCandles, getQuotes } from "@/lib/market/data";
import { OrderError, placeOrder } from "@/lib/orders/service";
import { notifyUser } from "@/lib/notify";
import { buildCustomStrategy, type CustomRules } from "@/lib/engine/custom";
import { defaultParams, getStrategy } from "@/lib/engine/strategies";
import { alignBenchmarkToSymbol } from "@/lib/engine/benchmark";
import { istDateString } from "@/lib/ist";
import type { Candle, StrategyDef } from "@/lib/engine/types";
import type { SessionUser } from "@/lib/auth/session";

/**
 * Rebuilds a runnable strategy from a saved-strategy row (built-in or custom).
 * Returns null when the saved data is corrupt or unknown.
 */
export function strategyFromSaved(
  saved: Pick<SavedStrategy, "strategyId" | "paramsJson" | "rulesJson">
): { def: StrategyDef; params: Record<string, number> } | null {
  try {
    if (saved.strategyId === "custom") {
      if (!saved.rulesJson) return null;
      const rules = JSON.parse(saved.rulesJson) as CustomRules;
      return { def: buildCustomStrategy(rules), params: {} };
    }
    const def = getStrategy(saved.strategyId);
    if (!def) return null;
    const parsed = JSON.parse(saved.paramsJson || "{}") as { params?: Record<string, unknown> } | Record<string, unknown>;
    const raw = ((parsed as { params?: Record<string, unknown> }).params ?? parsed) as Record<string, unknown>;
    const params = { ...defaultParams(def) };
    for (const p of def.params) {
      const v = raw[p.key];
      if (typeof v === "number" && Number.isFinite(v)) params[p.key] = v;
    }
    return { def, params };
  } catch {
    return null;
  }
}

/**
 * Default paper order size for automatic orders:
 * - BUY: fit inside the user's max order value and available cash.
 * - SELL: sell the whole DELIVERY holding of that symbol.
 * All orders still pass through the server risk checks in placeOrder().
 */
export async function defaultPaperQuantity(
  userId: string,
  symbol: string,
  side: "BUY" | "SELL",
  price: number
): Promise<number> {
  if (side === "SELL") {
    const positions = await prisma.position.findMany({ where: { userId, symbol, product: "DELIVERY" } });
    return Math.max(0, positions.reduce((a, p) => a + Math.max(0, p.quantity), 0));
  }
  if (!Number.isFinite(price) || price <= 0) return 0;
  const [settings, account] = await Promise.all([
    prisma.riskSetting.findUnique({ where: { userId } }),
    prisma.portfolioAccount.findUnique({ where: { userId } }),
  ]);
  const maxOrder = settings?.maxOrderValue ?? 100000;
  const cash = account?.cash ?? 0;
  const budget = Math.min(maxOrder, cash * 0.95);
  return Math.max(0, Math.floor(budget / price));
}

/** API-safe view of a SavedStrategy row. */
export function serializeSavedStrategy(s: {
  id: string;
  name: string;
  strategyId: string;
  symbol: string;
  paramsJson: string;
  rulesJson: string;
  autoPaper: boolean;
  lastAutoBar: string;
  lastAutoAt: Date | null;
  createdAt: Date;
}) {
  let params: Record<string, unknown> = {};
  let customRules: unknown = null;
  try {
    const parsed = JSON.parse(s.paramsJson || "{}") as { params?: Record<string, unknown> } | Record<string, unknown>;
    params = ((parsed as { params?: Record<string, unknown> }).params ?? parsed) as Record<string, unknown>;
  } catch {
    params = {};
  }
  try {
    customRules = s.rulesJson ? JSON.parse(s.rulesJson) : null;
  } catch {
    customRules = null;
  }
  return {
    id: s.id,
    name: s.name,
    strategyId: s.strategyId,
    symbol: s.symbol,
    params,
    customRules,
    autoPaper: s.autoPaper,
    lastAutoBar: s.lastAutoBar,
    lastAutoAt: s.lastAutoAt,
    createdAt: s.createdAt,
  };
}

/** Last completed IST trading date (bars with this date or later are not final yet). */
export function istToday(now = new Date()): string {
  return istDateString(now);
}

export function sessionUserFromRow(u: User): SessionUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    emailVerified: u.emailVerified,
    riskAcknowledgedAt: u.riskAcknowledgedAt,
    killSwitch: u.killSwitch,
  };
}

/**
 * "Live offline" paper automation: evaluates each auto-paper saved strategy on
 * the last COMPLETED daily candle and places PAPER market orders when a signal
 * fires. Idempotent per bar (bar date + side) so reruns never double-trade.
 */
export async function runAutoPaperStrategies(): Promise<{ evaluated: number; orders: number; skipped: number; errors: number }> {
  const strategies = await prisma.savedStrategy.findMany({ where: { autoPaper: true }, take: 100 });
  const summary = { evaluated: 0, orders: 0, skipped: 0, errors: 0 };
  if (strategies.length === 0) return summary;
  const today = istToday();

  // Benchmark series for relative-momentum strategies (others ignore it).
  // Fetched once per run; without it momentum rotation would silently trade
  // absolute momentum while its reasons still claim "versus NIFTY 50".
  let benchmark: Candle[] = [];
  try {
    benchmark = (await getCandles("NIFTY50", { limit: 1500 })).candles;
  } catch (e) {
    logger.warn("auto_paper_benchmark_fetch_failed", { err: String(e) });
  }

  for (const saved of strategies) {
    try {
      const user = await prisma.user.findUnique({ where: { id: saved.userId } });
      if (!user || user.deletedAt || !user.emailVerified || user.killSwitch || !saved.symbol) continue;
      const built = strategyFromSaved(saved);
      if (!built) continue;

      const { candles } = await getCandles(saved.symbol, { limit: 1500 });
      // Exclude today's still-forming bar (and anything newer).
      const completed = candles.filter((c) => c.ts < today);
      if (completed.length < 60) continue;
      const lastIdx = completed.length - 1;
      const barTs = completed[lastIdx].ts;
      if (saved.lastAutoBar === barTs) continue;

      const signals = built.def.signals(
        completed,
        built.params,
        benchmark.length ? alignBenchmarkToSymbol(completed, benchmark) : undefined
      );
      const sig = signals.find((s) => s.index === lastIdx);
      summary.evaluated++;
      // Saved only once the signal has been dealt with: if this run dies before
      // that, the next one picks the bar up again.
      const markBarDone = () =>
        prisma.savedStrategy.update({
          where: { id: saved.id },
          data: { lastAutoBar: barTs, lastAutoAt: new Date() },
        });
      const orderKey = `auto-${saved.id}-${barTs}-${sig?.side}`;
      // An earlier run may have placed the order and stopped before saving.
      if (!sig || (await prisma.order.findUnique({ where: { idempotencyKey: orderKey }, select: { id: true } }))) {
        await markBarDone();
        continue;
      }

      const quote = (await getQuotes([saved.symbol]))[0];
      const price = quote?.lastPrice ?? completed[lastIdx].close;
      const qty = await defaultPaperQuantity(user.id, saved.symbol, sig.side, price);
      if (qty < 1) {
        summary.skipped++;
        await notifyUser(
          user.id,
          `Auto paper skipped: ${saved.symbol}`,
          `${saved.name}: ${sig.side} signal on ${barTs} was not placed — no funds, no holdings, or order size below one share.`
        );
        await markBarDone();
        continue;
      }

      try {
        const order = await placeOrder(
          sessionUserFromRow(user),
          {
            symbol: saved.symbol,
            side: sig.side,
            quantity: qty,
            orderType: "MARKET",
            product: "DELIVERY",
            mode: "PAPER",
            automated: true,
          },
          orderKey,
          "cron"
        );
        summary.orders++;
        await audit({
          userId: user.id,
          category: "STRATEGY",
          action: "STRATEGY.AUTO_ORDER",
          target: saved.id,
          detail: { symbol: saved.symbol, side: sig.side, qty, orderId: order.id, barTs },
        });
        await notifyUser(
          user.id,
          `Auto paper ${sig.side}: ${saved.symbol}`,
          `${saved.name}: ${sig.reason} Order ${order.status.toLowerCase()}${order.avgFillPrice ? ` at ₹${order.avgFillPrice}` : ""} for ${qty} share(s).`
        );
      } catch (e) {
        // Only a definite refusal settles the bar. A failed quote or a dropped
        // connection is retried by the next run.
        if (!(e instanceof OrderError) || e.status >= 500) throw e;
        const msg = e.message;
        summary.skipped++;
        await audit({
          userId: user.id,
          category: "STRATEGY",
          action: "STRATEGY.AUTO_ORDER_BLOCKED",
          target: saved.id,
          detail: { symbol: saved.symbol, side: sig.side, reason: msg.slice(0, 200), barTs },
        });
        await notifyUser(
          user.id,
          `Auto paper blocked: ${saved.symbol}`,
          `${saved.name}: ${sig.side} signal on ${barTs} was not placed. ${msg}`
        );
      }
      await markBarDone();
    } catch (e) {
      summary.errors++;
      logger.error("auto_paper_strategy_failed", { savedStrategyId: saved.id, err: String(e) });
    }
  }
  return summary;
}
