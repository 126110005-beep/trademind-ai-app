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
import type { BrokerAdapter, Quote } from "@/lib/market/types";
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

  // Cash / exposure snapshot for risk checks.
  const account = await prisma.portfolioAccount.findUnique({ where: { userId: user.id } });
  const positions = await prisma.position.findMany({ where: { userId: user.id } });
  const grossExposureNow = positions.reduce((a, p) => a + Math.max(0, p.quantity) * p.avgPrice, 0);
  const availableQty = positions
    .filter((p) => p.symbol === input.symbol)
    .reduce((a, p) => a + Math.max(0, p.quantity), 0);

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
    availableCash: account?.cash ?? 0,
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

  try {
    const result = await adapter.placeOrder({
      symbol: input.symbol,
      side: input.side,
      quantity: input.quantity,
      orderType: input.orderType,
      product: input.product,
      limitPrice: input.limitPrice,
    });

    if (!result.brokerOrderId) {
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
      order = await applyFill(order.id, user.id, fillPrice, input.quantity, charges.total, result.brokerOrderId, result.message);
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
  } catch (e) {
    if (e instanceof OrderError || e instanceof IllegalTransitionError) throw e;
    // Broker failure after submission: mark FAILED truthfully, never fake success.
    logger.error("order_submit_failed", { orderId: order.id, err: String(e) });
    try {
      assertTransition("SUBMITTED", "FAILED");
      await prisma.order.update({
        where: { id: order.id },
        data: { status: "FAILED", brokerMessage: "Broker communication failed — order not confirmed. Reconciliation pending.", finalAt: new Date() },
      });
      await audit({ userId: user.id, category: "ORDER", action: "ORDER.FAILED", target: order.id, detail: { reason: "broker_communication" }, ip });
    } catch {
      // transition race — leave for reconciler
    }
    throw new OrderError(502, "BROKER_FAILED", "Broker communication failed. The order was NOT confirmed — check the orders page before retrying.");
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
  const order = await prisma.$transaction(async (tx) => {
    let o = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (isTerminal(o.status)) return o;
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
        const newAvg = sameDirection
          ? (existing.avgPrice * Math.abs(oldQty) + price * qty) / (Math.abs(oldQty) + qty)
          : price; // position closed or reversed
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
    return o;
  });
  // Audit AFTER the transaction commits: audit writes to the same DB and a
  // nested write inside the transaction deadlocks on SQLite.
  if (order.status === "FILLED") {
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

  const adapter = await getBrokerAdapter({ mode: order.mode, userId: order.userId });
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

/**
 * Reconciler: any order stuck in a transient state for > 60s is checked with
 * the broker before ANY retry is attempted. Paper orders resolve from the
 * paper feed; live orders query order status.
 */
export async function reconcileStuckOrders(userId: string): Promise<number> {
  const cutoff = new Date(Date.now() - 60_000);
  const stuck = await prisma.order.findMany({
    where: { userId, status: { in: ["PENDING_SUBMIT", "SUBMITTED"] }, createdAt: { lt: cutoff } },
  });
  let fixed = 0;
  for (const order of stuck) {
    if (order.brokerOrderId) {
      const adapter = await getBrokerAdapter({ mode: order.mode, userId }).catch(() => null);
      const remote = adapter
        ? await adapter.getOrder(order.brokerOrderId).catch(() => null)
        : null;
      if (remote?.status === "COMPLETE" && remote.avgFillPrice) {
        await applyFill(order.id, userId, remote.avgFillPrice, remote.filledQty || order.quantity, 0, order.brokerOrderId, remote.message);
        fixed++;
        continue;
      }
      if (remote?.status === "REJECTED") {
        assertTransition(order.status, "REJECTED");
        await prisma.order.update({ where: { id: order.id }, data: { status: "REJECTED", brokerMessage: remote.message, finalAt: new Date() } });
        await audit({ userId, category: "ORDER", action: "ORDER.RECONCILED_REJECTED", target: order.id });
        fixed++;
        continue;
      }
      if (remote?.status === "OPEN") {
        assertTransition(order.status, "ACCEPTED");
        await prisma.order.update({ where: { id: order.id }, data: { status: "ACCEPTED", brokerMessage: remote.message } });
        await audit({ userId, category: "ORDER", action: "ORDER.RECONCILED_OPEN", target: order.id });
        fixed++;
        continue;
      }
      // Still unknown → mark FAILED truthfully rather than retrying blind.
      assertTransition(order.status, "FAILED");
      await prisma.order.update({
        where: { id: order.id },
        data: { status: "FAILED", brokerMessage: "Reconciliation could not confirm the order — do NOT resubmit without checking the broker app.", finalAt: new Date() },
      });
      await audit({ userId, category: "ORDER", action: "ORDER.RECONCILED_UNKNOWN", target: order.id });
      fixed++;
    } else {
      // Never reached a broker: safe to fail locally.
      assertTransition(order.status, "FAILED");
      await prisma.order.update({
        where: { id: order.id },
        data: { status: "FAILED", brokerMessage: "Order never reached the broker (submission interrupted).", finalAt: new Date() },
      });
      await audit({ userId, category: "ORDER", action: "ORDER.RECONCILED_LOCAL_FAIL", target: order.id });
      fixed++;
    }
  }
  return fixed;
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
  // Resting orders here are PAPER only, so always use the simulated broker.
  const adapter = await getBrokerAdapter({ mode: "PAPER" });
  const symbols = [...new Set(resting.map((o) => o.symbol))];
  const quotes = await adapter.quote(symbols);
  const bySymbol = new Map(quotes.map((q) => [q.symbol, q.lastPrice]));
  let filled = 0;
  for (const order of resting) {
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
