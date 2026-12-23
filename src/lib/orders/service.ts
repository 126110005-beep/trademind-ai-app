import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/log";
import { incrementDailyCounter } from "@/lib/rate-limit";
import { computeCharges } from "@/lib/engine/charges";
import { paperLimitFillPrice } from "@/lib/market/mock-broker";
import { getBrokerAdapter } from "@/lib/market/upstox";
import { assertTransition, canCancel, isTerminal, IllegalTransitionError } from "./state-machine";
import { runRiskChecks } from "./risk";
import type { Order, OrderMode, OrderSide, OrderType, ProductType } from "@prisma/client";
import type { BrokerAdapter, PlaceOrderResult, Quote, RemoteOrder } from "@/lib/market/types";
import type { SessionUser } from "@/lib/auth/session";

export class OrderError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>
  ) {
    super(message);
  }
}

export interface PlaceOrderInput {
  symbol: string;
  side: OrderSide;
  quantity: number;
  orderType: OrderType;
  product: ProductType;
  limitPrice?: number;
  mode: OrderMode;
}

/**
 * Place an order (paper or live). Idempotent via idempotencyKey unique
 * constraint — retrying with the same key returns the original order.
 * All state transitions are audited; broker responses are recorded verbatim
 * (secret-free fields only).
 */
export async function placeOrder(
  user: SessionUser,
  input: PlaceOrderInput,
  idempotencyKey: string,
  ip: string
): Promise<Order> {
  if (!user.emailVerified) throw new OrderError(403, "EMAIL_UNVERIFIED", "Verify your email before placing orders");

  // Idempotency: fast path.
  const existing = await prisma.order.findUnique({ where: { idempotencyKey } });
  if (existing) {
    if (existing.userId !== user.id) {
      throw new OrderError(409, "IDEMPOTENCY_CONFLICT", "This idempotency key belongs to another session");
    }
    return existing;
  }

  // Resolve the adapter for THIS user and THIS mode (PAPER → simulated broker,
  // LIVE → the user's own Upstox connection).
  let adapter: BrokerAdapter;
  try {
    adapter = await getBrokerAdapter({ mode: input.mode, userId: user.id });
  } catch (e) {
    await audit({ userId: user.id, category: "BROKER", action: "ORDER.BROKER_UNAVAILABLE", target: input.symbol, detail: { mode: input.mode }, ip });
    throw new OrderError(409, "BROKER_NOT_READY", e instanceof Error ? e.message : "Broker is not ready");
  }

  // Reference price: for LIMIT use the limit; otherwise the last quote.
  let refPrice = input.limitPrice ?? 0;
  if (!refPrice) {
    let quotes: Quote[];
    try {
      quotes = await adapter.quote([input.symbol]);
    } catch (e) {
      throw new OrderError(502, "QUOTE_FAILED", e instanceof Error ? e.message : "Could not fetch a quote");
    }
    if (!quotes[0]) throw new OrderError(400, "UNKNOWN_SYMBOL", `No market data for ${input.symbol}`);
    refPrice = quotes[0].lastPrice;
  }
  const estimatedValue = refPrice * input.quantity;

  // Cash / exposure snapshot for risk checks. Resting (non-terminal) orders
  // RESERVE cash, exposure and holdings — otherwise several open limit orders
  // each pass on their own and overfill together once they fill.
  const [account, positions, resting] = await Promise.all([
    prisma.portfolioAccount.findUnique({ where: { userId: user.id } }),
    prisma.position.findMany({ where: { userId: user.id } }),
    prisma.order.findMany({
      where: {
        userId: user.id,
        status: { in: ["PENDING_SUBMIT", "SUBMITTED", "ACCEPTED", "PARTIALLY_FILLED"] },
      },
      select: { side: true, symbol: true, quantity: true, filledQty: true, estimatedValue: true },
    }),
  ]);
  const restingBuyValue = resting
    .filter((o) => o.side === "BUY")
    .reduce((a, o) => a + o.estimatedValue, 0);
  const restingSellQty = resting
    .filter((o) => o.side === "SELL" && o.symbol === input.symbol)
    .reduce((a, o) => a + Math.max(0, o.quantity - o.filledQty), 0);
  const grossExposureNow =
    positions.reduce((a, p) => a + Math.max(0, p.quantity) * p.avgPrice, 0) + restingBuyValue;
  const availableQty = Math.max(
    0,
    positions
      .filter((p) => p.symbol === input.symbol)
      .reduce((a, p) => a + Math.max(0, p.quantity), 0) - restingSellQty
  );
  const availableCash = Math.max(0, (account?.cash ?? 0) - restingBuyValue);

  const risk = await runRiskChecks({
    userId: user.id,
    userKillSwitch: user.killSwitch,
    mode: input.mode,
    symbol: input.symbol,
    side: input.side,
    quantity: input.quantity,
    orderType: input.orderType,
    limitPrice: input.limitPrice,
    refPrice,
    grossExposureNow,
    availableCash,
    availableQty,
  });

  if (!risk.ok) {
    await audit({
      userId: user.id,
      category: "RISK",
      action: "ORDER.BLOCKED",
      target: input.symbol,
      detail: { reason: risk.reason, mode: input.mode },
      ip,
    });
    throw new OrderError(422, "RISK_BLOCKED", `Order blocked by safety controls: ${risk.reason}`, {
      checks: risk.checks,
    });
  }

  // Create the durable order row first (idempotency constraint is the
  // race-safe guard against duplicate submissions).
  let order: Order;
  try {
    order = await prisma.order.create({
      data: {
        userId: user.id,
        idempotencyKey,
        mode: input.mode,
        symbol: input.symbol,
        side: input.side,
        quantity: input.quantity,
        orderType: input.orderType,
        product: input.product,
        limitPrice: input.limitPrice ?? null,
        estimatedValue,
        riskChecksJson: JSON.stringify(risk.checks),
        status: "PENDING_SUBMIT",
      },
    });
  } catch (e) {
    // P2002 = unique violation → concurrent duplicate submission.
    const dup = await prisma.order.findUnique({ where: { idempotencyKey } });
    if (dup) {
      await audit({
        userId: user.id,
        category: "RISK",
        action: "ORDER.DUPLICATE_PREVENTED",
        target: dup.id,
        detail: { mode: input.mode },
        ip,
      });
      return dup;
    }
    throw e;
  }
  await audit({ userId: user.id, category: "ORDER", action: "ORDER.PLACE", target: order.id, detail: { mode: input.mode, symbol: input.symbol, side: input.side, quantity: input.quantity, orderType: input.orderType, product: input.product, limitPrice: input.limitPrice ?? null }, ip });

  await incrementDailyCounter(user.id, "ORDER");

  // Submit to broker adapter.
  assertTransition(order.status, "SUBMITTED");
  await prisma.order.update({ where: { id: order.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
  await audit({ userId: user.id, category: "ORDER", action: "ORDER.SUBMITTED", target: order.id, detail: { mode: input.mode }, ip });

  // ---- Broker round-trip. A transport error means the outcome is UNKNOWN:
  // stay in SUBMITTED (non-terminal) so the reconciler can resolve the truth
  // before any retry path exists.
  let result: PlaceOrderResult;
  try {
    result = await adapter.placeOrder({
      symbol: input.symbol,
      side: input.side,
      quantity: input.quantity,
      orderType: input.orderType,
      product: input.product,
      limitPrice: input.limitPrice,
    });
  } catch (e) {
    if (e instanceof OrderError || e instanceof IllegalTransitionError) throw e;
    logger.error("order_submit_transport_failed", { orderId: order.id, err: String(e) });
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.SUBMIT_UNKNOWN", target: order.id, detail: { reason: "transport_error", mode: input.mode }, ip });
    throw new OrderError(502, "BROKER_UNKNOWN", "Broker communication failed after submission — the order outcome is UNKNOWN. Check the orders page before retrying; reconciliation will resolve it.");
  }

  if (!result.brokerOrderId) {
    if (result.status === "PENDING") {
      // No broker id and no confirmation: the order may still exist broker-side.
      await audit({ userId: user.id, category: "ORDER", action: "ORDER.SUBMIT_UNKNOWN", target: order.id, detail: { reason: "no_broker_id", mode: input.mode }, ip });
      throw new OrderError(502, "BROKER_UNKNOWN", result.message || "The broker did not confirm the order — outcome unknown. Reconciliation pending; do not resubmit yet.");
    }
    assertTransition("SUBMITTED", "REJECTED");
    order = await prisma.order.update({
      where: { id: order.id },
      data: { status: "REJECTED", brokerMessage: result.message, finalAt: new Date() },
    });
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.REJECTED", target: order.id, detail: { message: result.message }, ip });
    throw new OrderError(422, "BROKER_REJECTED", result.message);
  }

  if (result.status === "COMPLETE" && result.filled) {
    const fillPrice = result.avgFillPrice ?? refPrice;
    const charges = computeCharges(fillPrice, input.quantity, input.side, {
      ...getPaperFeeConfig(),
      product: input.product,
    });
    try {
      order = await applyFill(order.id, user.id, fillPrice, input.quantity, charges.total, result.brokerOrderId, result.message);
    } catch (e) {
      // The broker CONFIRMED the fill; only local bookkeeping failed. Never
      // mark FAILED here — the reconciler re-applies the fill from the broker.
      logger.error("order_fill_ledger_failed", { orderId: order.id, err: String(e) });
      await audit({ userId: user.id, category: "ORDER", action: "ORDER.FILL_PENDING_RECONCILIATION", target: order.id, detail: { price: fillPrice, qty: input.quantity, mode: input.mode }, ip });
      throw new OrderError(502, "FILL_UNBOOKED", "The broker confirmed the fill but it could not be booked yet — reconciliation will retry. Do not resubmit.");
    }
  } else {
    assertTransition("SUBMITTED", "ACCEPTED");
    order = await prisma.order.update({
      where: { id: order.id },
      data: {
        status: "ACCEPTED",
        brokerOrderId: result.brokerOrderId,
        brokerMessage: result.message,
      },
    });
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.ACCEPTED", target: order.id, detail: { message: result.message, mode: input.mode }, ip });
  }

  return order;
}

/**
 * Applies a broker-confirmed fill to the ledger (positions, cash, fills).
 * Only called with a REAL adapter confirmation — never speculatively.
 */
export async function applyFill(
  orderId: string,
  userId: string,
  price: number,
  qty: number,
  charges: number,
  brokerOrderId: string | null,
  brokerMessage?: string
): Promise<Order> {
  const { order, changed } = await prisma.$transaction(async (tx) => {
    let o = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (isTerminal(o.status)) return { order: o, changed: false };
    if (o.status === "ACCEPTED" || o.status === "SUBMITTED") assertTransition(o.status, "FILLED");
    o = await tx.order.update({
      where: { id: orderId },
      data: {
        status: "FILLED",
        filledQty: qty,
        avgFillPrice: price,
        charges,
        brokerOrderId: brokerOrderId ?? o.brokerOrderId,
        brokerMessage: brokerMessage ?? o.brokerMessage,
        finalAt: new Date(),
      },
    });
    // Ledger updates (paper mode; live mode reconciles from broker below).
    let grossRealized = 0;
    if (o.mode === "PAPER") {
      const signedQty = o.side === "BUY" ? qty : -qty;
      const value = price * qty;
      await tx.portfolioAccount.upsert({
        where: { userId },
        create: { userId, cash: o.side === "BUY" ? -value - charges : value - charges, startingCash: 1000000 },
        update: { cash: { increment: o.side === "BUY" ? -value - charges : value - charges } },
      });
      const existing = await tx.position.findUnique({
        where: { userId_symbol_product: { userId, symbol: o.symbol, product: o.product } },
      });
      if (!existing) {
        await tx.position.create({
          data: { userId, symbol: o.symbol, product: o.product, quantity: signedQty, avgPrice: price },
        });
      } else {
        const oldQty = existing.quantity;
        const sameDirection = oldQty === 0 || Math.sign(oldQty) === Math.sign(signedQty);
        const closes = oldQty !== 0 && Math.sign(oldQty) !== Math.sign(signedQty);
        const closedQty = closes ? Math.min(Math.abs(oldQty), qty) : 0;
        if (closedQty > 0) {
          grossRealized =
            oldQty > 0
              ? (price - existing.avgPrice) * closedQty
              : (existing.avgPrice - price) * closedQty;
        }
        const newQty = oldQty + signedQty;
        // A PARTIAL close (sell part of a long / buy back part of a short)
        // must keep the remaining cost basis — resetting it to the exit price
        // fabricated zero-P&L sales afterwards.
        const partialClose = closes && newQty !== 0 && Math.sign(newQty) === Math.sign(oldQty);
        const newAvg = partialClose
          ? existing.avgPrice
          : sameDirection
            ? (existing.avgPrice * Math.abs(oldQty) + price * qty) / (Math.abs(oldQty) + qty)
            : price; // full close (avg irrelevant) or reversal
        await tx.position.update({
          where: { id: existing.id },
          data: {
            quantity: newQty,
            avgPrice: newAvg,
            ...(closedQty > 0 ? { realizedPnl: { increment: grossRealized - charges } } : {}),
          },
        });
      }
    }
    await tx.fill.create({ data: { orderId, userId, quantity: qty, price, charges, realizedPnl: grossRealized } });
    return { order: o, changed: true };
  });
  // Audit AFTER the transaction commits: audit writes to the same DB and a
  // nested write inside the transaction deadlocks on SQLite.
  if (changed && order.status === "FILLED") {
    await audit({ userId, category: "ORDER", action: "ORDER.FILLED", target: orderId, detail: { price, qty, charges, mode: order.mode } });
  }
  return order;
}

/** Cancel a resting order (if allowed). */
export async function cancelOrder(user: SessionUser, orderId: string, ip: string): Promise<Order> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== user.id) throw new OrderError(404, "NOT_FOUND", "Order not found");
  if (isTerminal(order.status)) throw new OrderError(409, "TERMINAL", "Order is already final and cannot be cancelled");
  if (!canCancel(order.status)) throw new OrderError(409, "NOT_CANCELLABLE", "Order cannot be cancelled in current state");

  let adapter: BrokerAdapter;
  try {
    adapter = await getBrokerAdapter({ mode: order.mode, userId: order.userId });
  } catch (e) {
    throw new OrderError(409, "BROKER_NOT_READY", e instanceof Error ? e.message : "Broker is not ready");
  }
  if (order.brokerOrderId) {
    const res = await adapter.cancelOrder(order.brokerOrderId);
    if (!res.ok) {
      await audit({ userId: user.id, category: "ORDER", action: "ORDER.CANCEL_FAILED", target: order.id, detail: { message: res.message }, ip });
      throw new OrderError(502, "CANCEL_FAILED", res.message);
    }
  }
  assertTransition(order.status, "CANCELLED");
  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { status: "CANCELLED", brokerMessage: "Cancelled by user", finalAt: new Date() },
  });
  await audit({ userId: user.id, category: "ORDER", action: "ORDER.CANCELLED", target: order.id, detail: { mode: order.mode }, ip });
  return updated;
}

const RECONCILE_GIVE_UP_MS = 24 * 3600_000;

/**
 * Reconciler: any order stuck in a transient state for > 60s is checked with
 * the broker before ANY retry is attempted. Live resting orders (ACCEPTED /
 * PARTIALLY_FILLED) are also polled to catch fills and cancels. Paper orders
 * resolve from the paper feed; live orders query order status, and live orders
 * with no broker id are matched against the broker's order book. Wired into
 * the portfolio and orders read paths plus the cron tick, and stamps
 * lastReconciledAt.
 */
export async function reconcileStuckOrders(userId: string): Promise<number> {
  const cutoff = new Date(Date.now() - 60_000);
  const stuck = await prisma.order.findMany({
    where: {
      userId,
      createdAt: { lt: cutoff },
      OR: [
        { status: { in: ["PENDING_SUBMIT", "SUBMITTED"] } },
        // Live resting orders fill or cancel at the broker, not locally —
        // poll them so missed fills/cancels are resolved.
        { mode: "LIVE", status: { in: ["ACCEPTED", "PARTIALLY_FILLED"] } },
      ],
    },
  });
  if (stuck.length === 0) return 0;
  let fixed = 0;
  for (const order of stuck) {
    try {
      if (await reconcileOne(order)) fixed++;
    } catch (e) {
      logger.error("order_reconcile_failed", { orderId: order.id, err: String(e) });
    }
  }
  await prisma.portfolioAccount
    .updateMany({ where: { userId }, data: { lastReconciledAt: new Date() } })
    .catch(() => undefined);
  return fixed;
}

async function reconcileOne(input: Order): Promise<boolean> {
  let order = input;
  const auditReconciled = (action: string, detail: Record<string, unknown> = {}) =>
    audit({ userId: order.userId, category: "ORDER", action, target: order.id, detail });

  if (order.status === "PENDING_SUBMIT") {
    // Never handed to the broker: safe to fail locally.
    assertTransition(order.status, "FAILED");
    await prisma.order.update({
      where: { id: order.id },
      data: { status: "FAILED", brokerMessage: "Order never reached the broker (submission interrupted).", finalAt: new Date() },
    });
    await auditReconciled("ORDER.RECONCILED_LOCAL_FAIL");
    return true;
  }

  // Paper resting limit orders are matched by processPendingPaperLimits().
  // Do not age them out to FAILED here.
  if (order.mode === "PAPER" && (order.status === "ACCEPTED" || order.status === "PARTIALLY_FILLED")) {
    return false;
  }

  const adapter = await getBrokerAdapter({ mode: order.mode, userId: order.userId }).catch(() => null);

  // Live order with no broker id: try to adopt it from the order book.
  if (!order.brokerOrderId && order.mode === "LIVE" && adapter) {
    const adoptedId = await adoptFromOrderBook(order, adapter);
    if (adoptedId) {
      await prisma.order.update({ where: { id: order.id }, data: { brokerOrderId: adoptedId } });
      order = { ...order, brokerOrderId: adoptedId };
      await auditReconciled("ORDER.RECONCILED_ADOPTED", { brokerOrderId: adoptedId });
    }
  }

  let remote: RemoteOrder | null = null;
  if (order.brokerOrderId && adapter) {
    remote = await adapter.getOrder(order.brokerOrderId).catch(() => null);
  }

  if (remote?.status === "COMPLETE" && remote.avgFillPrice) {
    const filledQty = remote.filledQty || order.quantity;
    const charges = computeCharges(remote.avgFillPrice, filledQty, order.side, {
      ...getPaperFeeConfig(),
      product: order.product,
    });
    await applyFill(order.id, order.userId, remote.avgFillPrice, filledQty, charges.total, order.brokerOrderId, remote.message);
    await auditReconciled("ORDER.RECONCILED_FILLED", { price: remote.avgFillPrice });
    return true;
  }
  if (remote?.status === "REJECTED") {
    assertTransition(order.status, "REJECTED");
    await prisma.order.update({ where: { id: order.id }, data: { status: "REJECTED", brokerMessage: remote.message, finalAt: new Date() } });
    await auditReconciled("ORDER.RECONCILED_REJECTED");
    return true;
  }
  if (remote?.status === "OPEN") {
    if (order.status === "ACCEPTED" || order.status === "PARTIALLY_FILLED") return false; // still resting
    assertTransition(order.status, "ACCEPTED");
    await prisma.order.update({ where: { id: order.id }, data: { status: "ACCEPTED", brokerMessage: remote.message } });
    await auditReconciled("ORDER.RECONCILED_OPEN");
    return true;
  }
  if (remote?.status === "CANCELLED") {
    assertTransition(order.status, "CANCELLED");
    await prisma.order.update({
      where: { id: order.id },
      data: { status: "CANCELLED", brokerMessage: remote.message ?? "Cancelled at broker", finalAt: new Date() },
    });
    await auditReconciled("ORDER.RECONCILED_CANCELLED");
    return true;
  }

  // A live order already accepted by the broker must not be failed after the
  // 24h window when the broker cannot be reached — keep polling instead.
  if (order.mode === "LIVE" && (order.status === "ACCEPTED" || order.status === "PARTIALLY_FILLED")) {
    return false;
  }

  // Still unknown. A PAPER order with no broker id truly never reached the
  // (simulated) broker; everything else gets a retry window before being
  // failed — a WRONG terminal state here could hide a real fill.
  const resolvableNow = !order.brokerOrderId && order.mode === "PAPER";
  const giveUp = Date.now() - order.createdAt.getTime() > RECONCILE_GIVE_UP_MS;
  if (resolvableNow || giveUp) {
    assertTransition(order.status, "FAILED");
    await prisma.order.update({
      where: { id: order.id },
      data: {
        status: "FAILED",
        brokerMessage: resolvableNow
          ? "Order never reached the broker (submission interrupted)."
          : "Reconciliation could not confirm this order for 24h — check your broker app before acting. Do NOT resubmit blindly.",
        finalAt: new Date(),
      },
    });
    await auditReconciled(resolvableNow ? "ORDER.RECONCILED_LOCAL_FAIL" : "ORDER.RECONCILED_UNKNOWN");
    return true;
  }
  return false; // keep waiting; retried on the next read / cron tick
}

/** Find an unclaimed broker order matching symbol/side/quantity on the book. */
async function adoptFromOrderBook(order: Order, adapter: BrokerAdapter): Promise<string | null> {
  const book = await adapter.getOrderBook().catch(() => []);
  const claimed = await prisma.order.findMany({
    where: { userId: order.userId, brokerOrderId: { not: null } },
    select: { brokerOrderId: true },
  });
  const claimedIds = new Set(claimed.map((c) => c.brokerOrderId));
  const matches = book.filter(
    (b) =>
      b.symbol === order.symbol &&
      b.side === order.side &&
      b.quantity === order.quantity &&
      (b.status === "OPEN" || b.status === "COMPLETE" || b.status === "PENDING") &&
      !claimedIds.has(b.brokerOrderId)
  );
  return matches[0]?.brokerOrderId ?? null;
}

/**
 * Paper LIMIT order matching: fills resting paper orders whose limit was
 * touched by the paper feed. Called by the cron tick and on demand.
 */
export async function processPendingPaperLimits(): Promise<number> {
  const resting = await prisma.order.findMany({
    where: { mode: "PAPER", status: "ACCEPTED", orderType: "LIMIT" },
    take: 100,
  });
  if (resting.length === 0) return 0;
  // A resting limit order must not fill while its owner has the kill switch
  // ON, deleted the account, or never verified their email.
  const owners = await prisma.user.findMany({
    where: { id: { in: [...new Set(resting.map((o) => o.userId))] } },
    select: { id: true, killSwitch: true, deletedAt: true, emailVerified: true },
  });
  const blocked = new Set(
    owners.filter((u) => u.killSwitch || u.deletedAt || !u.emailVerified).map((u) => u.id)
  );
  const fillable = resting.filter((o) => !blocked.has(o.userId));
  if (fillable.length === 0) return 0;
  // Resting orders here are PAPER only, so always use the simulated broker.
  const adapter = await getBrokerAdapter({ mode: "PAPER" });
  const symbols = [...new Set(fillable.map((o) => o.symbol))];
  const quotes = await adapter.quote(symbols);
  const bySymbol = new Map(quotes.map((q) => [q.symbol, q.lastPrice]));
  let filled = 0;
  for (const order of fillable) {
    const last = bySymbol.get(order.symbol);
    if (!last) continue;
    const fillPrice = paperLimitFillPrice({ side: order.side, limitPrice: order.limitPrice }, last);
    if (fillPrice) {
      const charges = computeCharges(fillPrice, order.quantity, order.side, {
        ...getPaperFeeConfig(),
        product: order.product,
      });
      await applyFill(order.id, order.userId, fillPrice, order.quantity, charges.total, order.brokerOrderId, "Filled by paper market tick");
      filled++;
    }
  }
  return filled;
}

/** Paper fee defaults for ledger charges (matches the backtest defaults). */
export function getPaperFeeConfig() {
  const env = getEnv();
  void env;
  return {
    initialCapital: 1000000,
    positionSizePct: 95,
    slippagePct: 0.05,
    brokerage: { flatPerOrder: 20, pctPerOrder: 0.03, useFlatBelowValue: 200000 },
    stt: { deliveryBuy: 0.1, deliverySell: 0.1, intradaySell: 0.025 },
    exchangeFeePct: 0.00297,
    sebiFeePerCrore: 10,
    gstPct: 18,
    stampDutyPct: 0.015,
    product: "DELIVERY" as const,
    benchmark: "NIFTY50",
    riskFreePct: 6,
    trainTestSplitPct: 70,
    walkForward: { enabled: false, windows: 3 },
    sensitivity: { enabled: false, steps: 5 },
  };
}

export async function ensureUserDefaults(userId: string): Promise<void> {
  await prisma.portfolioAccount.upsert({
    where: { userId },
    create: { userId, cash: 1000000, startingCash: 1000000 },
    update: {},
  });
  await prisma.riskSetting.upsert({
    where: { userId },
    create: {
      userId,
      maxOrderValue: 100000,
      maxGrossExposure: 500000,
      dailyLossLimit: 50000,
      maxOrdersPerDay: 50,
    },
    update: {},
  });
  await prisma.brokerConnection.upsert({
    where: { userId },
    create: { userId, status: "NOT_CONNECTED" },
    update: {},
  });
}
