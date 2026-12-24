import { and, or } from "@prisma/orm-postgres/orm-client";
import { db, orm, type Orm } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/log";
import { incrementDailyCounter } from "@/lib/rate-limit";
import { computeCharges } from "@/lib/engine/charges";
import { DEFAULT_FEE_CONFIG, type FeeConfig } from "@/lib/engine/types";
import { paperLimitFillPrice } from "@/lib/market/mock-broker";
import { getBrokerAdapter } from "@/lib/market/upstox";
import { canCancel, isTerminal, sourcesFor } from "./state-machine";
import { runRiskChecks, type RiskCheckResult } from "./risk";
import type { Order, OrderMode, OrderSide, OrderStatus, OrderType, ProductType } from "@/lib/db-types";

/** Column values an order update may set. */
type OrderPatch = Partial<Omit<Order, "id" | "userId" | "idempotencyKey" | "createdAt">>;

/** Transaction options for the order ledger. */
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
  /** Set by strategies and webhooks; the kill switch stops these completely. */
  automated?: boolean;
}

const OPEN_STATUSES: OrderStatus[] = ["PENDING_SUBMIT", "SUBMITTED", "ACCEPTED", "PARTIALLY_FILLED"];
const STARTING_CASH = 1000000;
// Generous limits: every statement is a network round trip on a hosted database.
// Prisma 8 has no `maxWait`; the pool's connectionTimeoutMillis bounds the wait for a connection.
const TX_OPTIONS = { timeout: 20_000 };

/**
 * Serialises all money-moving work for one user. Writing the account row first
 * takes its row lock (Postgres) or the write lock (SQLite), so a second
 * transaction for the same user waits here and then reads committed state.
 */
async function lockAccount(o: Orm, userId: string) {
  await o.PortfolioAccount.upsert({ create: { userId, cash: STARTING_CASH, startingCash: STARTING_CASH }, update: {}, conflictOn: ["userId"] });
  // SELECT ... FOR UPDATE: the lock is what serialises the ledger.
  const row = await o.PortfolioAccount.where({ userId }).forUpdate().firstOrThrow();
  return row;
}

/**
 * Moves an order to `to` only if it is still in a state that allows it. Returns
 * changed=false (and the current row) when another request got there first.
 */
async function transition(
  orderId: string,
  to: OrderStatus,
  data: OrderPatch = {},
  from: OrderStatus[] = sourcesFor(to)
): Promise<{ order: Order; changed: boolean }> {
  const updated = await orm.Order.where((m) => and(m.id.eq(orderId), m.status.in(from))).updateAll({
    ...data,
    status: to,
  });
  const order = await orm.Order.where({ id: orderId }).firstOrThrow();
  return { order, changed: updated.length === 1 };
}

/** A repeated idempotency key must describe the same order, not just any order. */
function assertSameRequest(existing: Order, userId: string, input: PlaceOrderInput, limitPrice: number | null): void {
  if (existing.userId !== userId) {
    throw new OrderError(409, "IDEMPOTENCY_CONFLICT", "This idempotency key belongs to another session");
  }
  const same =
    existing.mode === input.mode &&
    existing.symbol === input.symbol &&
    existing.side === input.side &&
    existing.quantity === input.quantity &&
    existing.orderType === input.orderType &&
    existing.product === input.product &&
    existing.limitPrice === limitPrice;
  if (!same) {
    throw new OrderError(
      409,
      "IDEMPOTENCY_MISMATCH",
      "This idempotency key was already used for a different order. No new order was placed."
    );
  }
}

interface BrokerSnapshot {
  takenAt: Date;
  cash: number;
  dayPnl: number;
  /** Cost of everything held at the broker (all symbols). */
  exposure: number;
  /** Units of the ordered symbol that the broker would let us sell. */
  heldQty: number;
  /** Of those, units already committed to other sells at the broker. */
  committedQty: number;
}

/** Real funds and holdings for a LIVE order. Never falls back to paper values. */
async function readBrokerSnapshot(adapter: BrokerAdapter, input: PlaceOrderInput): Promise<BrokerSnapshot> {
  const takenAt = new Date();
  const [funds, holdings, positions] = await Promise.all([
    adapter.getFunds(),
    adapter.getHoldings(),
    adapter.getPositions(),
  ]);
  const long = positions.filter((p) => p.quantity > 0);
  const held = input.product === "DELIVERY" ? holdings.filter((h) => h.symbol === input.symbol) : [];
  const matching = long.filter((p) => p.symbol === input.symbol && p.product === input.product);
  return {
    takenAt,
    cash: funds.available,
    dayPnl: positions.reduce((a, p) => a + p.realizedToday, 0),
    exposure:
      holdings.reduce((a, h) => a + h.quantity * h.avgPrice, 0) +
      long.reduce((a, p) => a + p.quantity * p.avgPrice, 0),
    heldQty: held.reduce((a, h) => a + h.quantity, 0) + matching.reduce((a, p) => a + p.quantity, 0),
    committedQty: held.reduce((a, h) => a + h.usedQuantity, 0),
  };
}

/** Risk-check inputs, read inside the transaction that will create the order. */
async function readRiskPosition(
  o: Orm,
  userId: string,
  input: PlaceOrderInput,
  paperCash: number,
  broker: BrokerSnapshot | null
) {
  // Resting (non-terminal) orders RESERVE cash, exposure and holdings —
  // otherwise several open limit orders each pass on their own and overfill
  // together once they fill. Paper and live orders never reserve each other.
  const resting = await o.Order.where((m) =>
    and(m.userId.eq(userId), m.mode.eq(input.mode), m.status.in(OPEN_STATUSES))
  ).all();
  const openValue = (o: Order) => (o.estimatedValue * Math.max(0, o.quantity - o.filledQty)) / o.quantity;
  const cashNeeded = (o: Order) => {
    const value = openValue(o);
    return value + computeCharges(value, 1, "BUY", { ...getPaperFeeConfig(), product: o.product }).total;
  };
  const restingBuys = resting.filter((o) => o.side === "BUY");
  const restingBuyValue = restingBuys.reduce((a, o) => a + openValue(o), 0);
  const restingSellQty = resting
    .filter((o) => o.side === "SELL" && o.symbol === input.symbol && o.product === input.product)
    .reduce((a, o) => a + Math.max(0, o.quantity - o.filledQty), 0);

  if (broker) {
    // The broker's own margin and holdings already account for orders it knew
    // about when the snapshot was taken; reserve only the ones it may not have.
    const unseen = restingBuys.filter(
      (o) => !o.brokerOrderId || !o.submittedAt || o.submittedAt >= broker.takenAt
    );
    return {
      grossExposureNow: broker.exposure + restingBuyValue,
      availableCash: Math.max(0, broker.cash - unseen.reduce((a, o) => a + cashNeeded(o), 0)),
      availableQty: Math.max(0, broker.heldQty - Math.max(broker.committedQty, restingSellQty)),
      brokerDayPnl: broker.dayPnl,
    };
  }

  const positions = await o.Position.where({ userId }).all();
  return {
    grossExposureNow:
      positions.reduce((a, p) => a + Math.max(0, p.quantity) * p.avgPrice, 0) + restingBuyValue,
    availableCash: Math.max(0, paperCash - restingBuys.reduce((a, o) => a + cashNeeded(o), 0)),
    // Per product: a delivery holding cannot cover an intraday sell. The fill
    // is booked against the (symbol, product) position, so counting both would
    // let the sell open a short.
    availableQty: Math.max(
      0,
      positions
        .filter((p) => p.symbol === input.symbol && p.product === input.product)
        .reduce((a, p) => a + Math.max(0, p.quantity), 0) - restingSellQty
    ),
  };
}

/**
 * Place an order (paper or live). Idempotent via idempotencyKey unique
 * constraint — retrying with the same key returns the original order, and
 * reusing the key for a different order is an error.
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

  // A limit price sent with a MARKET order means nothing to the broker. It must
  // not reach the risk checks either: they would size the order with it.
  const limitPrice = input.orderType === "LIMIT" ? (input.limitPrice ?? null) : null;
  if (input.orderType === "LIMIT" && !(limitPrice && limitPrice > 0)) {
    throw new OrderError(400, "LIMIT_PRICE_REQUIRED", "Limit orders require a limit price");
  }

  // Idempotency: fast path.
  const existing = await orm.Order.where({ idempotencyKey }).first();
  if (existing) {
    assertSameRequest(existing, user.id, input, limitPrice);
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
  let refPrice = limitPrice ?? 0;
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
  const estimatedCharges = computeCharges(refPrice, input.quantity, input.side, {
    ...getPaperFeeConfig(),
    product: input.product,
  }).total;

  // LIVE orders are judged on the real broker account. Read it before the
  // transaction so no database lock is held during network calls.
  let broker: BrokerSnapshot | null = null;
  if (input.mode === "LIVE") {
    try {
      broker = await readBrokerSnapshot(adapter, input);
    } catch (e) {
      logger.error("broker_snapshot_failed", { userId: user.id, err: String(e) });
      throw new OrderError(502, "BROKER_ACCOUNT_UNAVAILABLE", "Could not read your funds and holdings from the broker, so the order was not placed.");
    }
  }

  // Check the limits and create the durable order row under one lock. Without
  // it, parallel requests all pass against the same balance and overspend.
  type Decision =
    | { kind: "blocked"; risk: RiskCheckResult }
    | { kind: "duplicate"; order: Order }
    | { kind: "created"; order: Order };
  let decision: Decision;
  try {
    decision = await db.transaction(async (tx): Promise<Decision> => {
      const o = tx.orm.public;
      const account = await lockAccount(o, user.id);
      const twin = await o.Order.where({ idempotencyKey }).first();
      if (twin) return { kind: "duplicate", order: twin };

      const position = await readRiskPosition(o, user.id, input, account.cash, broker);
      const risk = await runRiskChecks(
        {
          userId: user.id,
          userKillSwitch: user.killSwitch,
          mode: input.mode,
          symbol: input.symbol,
          side: input.side,
          quantity: input.quantity,
          orderType: input.orderType,
          limitPrice: limitPrice ?? undefined,
          refPrice,
          estimatedCharges,
          automated: input.automated,
          ...position,
        },
        o
      );
      if (!risk.ok) return { kind: "blocked", risk };

      const order = await o.Order.create({
        userId: user.id,
        idempotencyKey,
        mode: input.mode,
        symbol: input.symbol,
        side: input.side,
        quantity: input.quantity,
        orderType: input.orderType,
        product: input.product,
        limitPrice,
        estimatedValue,
        riskChecksJson: JSON.stringify(risk.checks),
        status: "PENDING_SUBMIT",
      });
      await incrementDailyCounter(user.id, "ORDER", o);
      return { kind: "created", order };
    }, TX_OPTIONS);
  } catch (e) {
    // Unique violation: the same key was used concurrently by another user.
    const dup = await orm.Order.where({ idempotencyKey }).first();
    if (!dup) throw e;
    decision = { kind: "duplicate", order: dup };
  }

  // Audit AFTER the transaction commits: audit writes to the same DB, and a
  // write from outside the transaction would wait for its lock.
  if (decision.kind === "blocked") {
    const { risk } = decision;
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
  if (decision.kind === "duplicate") {
    assertSameRequest(decision.order, user.id, input, limitPrice);
    await audit({
      userId: user.id,
      category: "RISK",
      action: "ORDER.DUPLICATE_PREVENTED",
      target: decision.order.id,
      detail: { mode: input.mode },
      ip,
    });
    return decision.order;
  }

  let order = decision.order;
  await audit({ userId: user.id, category: "ORDER", action: "ORDER.PLACE", target: order.id, detail: { mode: input.mode, symbol: input.symbol, side: input.side, quantity: input.quantity, orderType: input.orderType, product: input.product, limitPrice }, ip });

  // Claim the submission. If the user cancelled (or the reconciler expired) the
  // order in the meantime, it must not be sent.
  const claim = await transition(order.id, "SUBMITTED", { submittedAt: new Date() });
  if (!claim.changed) return claim.order;
  await audit({ userId: user.id, category: "ORDER", action: "ORDER.SUBMITTED", target: order.id, detail: { mode: input.mode }, ip });

  // ---- Broker round-trip. A transport error means the outcome is UNKNOWN:
  // stay in SUBMITTED (non-terminal) so the reconciler can resolve the truth
  // before any retry path exists.
  const unknownOutcome = async (reason: string, message: string) => {
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.SUBMIT_UNKNOWN", target: order.id, detail: { reason, mode: input.mode }, ip });
    return new OrderError(502, "BROKER_UNKNOWN", message);
  };
  let result: PlaceOrderResult;
  try {
    result = await adapter.placeOrder({
      symbol: input.symbol,
      side: input.side,
      quantity: input.quantity,
      orderType: input.orderType,
      product: input.product,
      limitPrice: limitPrice ?? undefined,
      tag: order.id,
    });
  } catch (e) {
    logger.error("order_submit_transport_failed", { orderId: order.id, err: String(e) });
    throw await unknownOutcome(
      "transport_error",
      "Broker communication failed after submission — the order outcome is UNKNOWN. Check the orders page before retrying; reconciliation will resolve it."
    );
  }

  if (result.status === "REJECTED") {
    ({ order } = await transition(order.id, "REJECTED", { brokerMessage: result.message, finalAt: new Date() }));
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.REJECTED", target: order.id, detail: { message: result.message }, ip });
    throw new OrderError(422, "BROKER_REJECTED", result.message);
  }
  if (!result.brokerOrderId) {
    // Not rejected, but no broker id either: the order may exist broker-side.
    throw await unknownOutcome(
      "no_broker_id",
      result.message || "The broker did not confirm the order — outcome unknown. Reconciliation pending; do not resubmit yet."
    );
  }

  if (result.status === "COMPLETE" && result.filled) {
    try {
      const fill = await applyFill({
        orderId: order.id,
        status: "FILLED",
        filledQty: result.filledQty ?? input.quantity,
        avgPrice: result.avgFillPrice ?? refPrice,
        brokerOrderId: result.brokerOrderId,
        brokerMessage: result.message,
      });
      return fill.order;
    } catch (e) {
      logger.error("order_fill_ledger_failed", { orderId: order.id, err: String(e) });
      await audit({ userId: user.id, category: "ORDER", action: "ORDER.FILL_NOT_BOOKED", target: order.id, detail: { mode: input.mode }, ip });
      // The booking is one transaction, so nothing was half-written.
      throw new OrderError(
        502,
        "FILL_UNBOOKED",
        input.mode === "PAPER"
          ? "The paper fill could not be saved. Your cash and positions did not change; check the orders page before trying again."
          : "The broker confirmed the fill but it could not be booked yet — reconciliation will retry. Do not resubmit."
      );
    }
  }

  const accepted = await transition(order.id, "ACCEPTED", {
    brokerOrderId: result.brokerOrderId,
    brokerMessage: result.message,
  });
  if (accepted.changed) {
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.ACCEPTED", target: order.id, detail: { message: result.message, mode: input.mode }, ip });
  } else if (!accepted.order.brokerOrderId) {
    // Something else moved the order first; never lose the broker's id.
    const updated = await orm.Order.where({ id: order.id }).updateFirst({ brokerOrderId: result.brokerOrderId });
    if (!updated) throw new Error("Order row disappeared while recording the broker id");
    return updated;
  }
  return accepted.order;
}

export interface FillInput {
  orderId: string;
  /** Order status after this fill. */
  status: "PARTIALLY_FILLED" | "FILLED" | "CANCELLED" | "REJECTED";
  /** CUMULATIVE filled quantity and its average price, as brokers report it. */
  filledQty: number;
  avgPrice: number;
  brokerOrderId?: string | null;
  brokerMessage?: string;
}

/**
 * Books a broker-confirmed fill (order row, fill row, and for paper orders cash
 * and position) in one transaction. Only called with a REAL adapter
 * confirmation — never speculatively.
 *
 * Quantities are cumulative, so calling it again with the same totals books
 * nothing, and an order that is cancelled after a partial fill keeps the part
 * that did fill. `changed` is false when the order was already final.
 */
export async function applyFill(fill: FillInput): Promise<{ order: Order; changed: boolean }> {
  const { userId } = await orm.Order.where({ id: fill.orderId }).select("userId").firstOrThrow();

  const result = await db.transaction(async (tx) => {
    const o = tx.orm.public;
    const account = await lockAccount(o, userId);
    const before = await o.Order.where({ id: fill.orderId }).firstOrThrow();
    const unchanged = { order: before, changed: false, qty: 0, price: 0, charges: 0 };
    if (!sourcesFor(fill.status).includes(before.status)) return unchanged;

    const filledQty = Math.max(before.filledQty, Math.min(fill.filledQty, before.quantity));
    const qty = filledQty - before.filledQty;
    if (qty === 0 && fill.status === "PARTIALLY_FILLED") return unchanged;

    // Price and charges of just this slice, derived from the running totals.
    const price = qty > 0 ? (fill.avgPrice * filledQty - (before.avgFillPrice ?? 0) * before.filledQty) / qty : 0;
    const totalCharges = computeCharges(fill.avgPrice, filledQty, before.side, {
      ...getPaperFeeConfig(),
      product: before.product,
    }).total;
    const charges = qty > 0 ? Math.max(0, totalCharges - before.charges) : 0;

    // The WHERE clause is the guard: a cancel does not take the account lock.
    const updated = await o.Order.where((m) =>
      and(m.id.eq(before.id), m.status.eq(before.status), m.filledQty.eq(before.filledQty))
    ).updateAll({
      status: fill.status,
      ...(qty > 0 ? { filledQty, avgFillPrice: fill.avgPrice, charges: before.charges + charges } : {}),
      brokerOrderId: fill.brokerOrderId ?? before.brokerOrderId,
      brokerMessage: fill.brokerMessage ?? before.brokerMessage,
      ...(isTerminal(fill.status) ? { finalAt: new Date() } : {}),
    });
    const order = await o.Order.where({ id: before.id }).firstOrThrow();
    if (updated.length === 0) return { ...unchanged, order };

    if (qty > 0) {
      // The paper ledger is ours; live cash and positions live at the broker.
      const realizedPnl =
        order.mode === "PAPER" ? await bookPaperLedger(o, account.userId, order, qty, price, charges) : 0;
      await o.Fill.create({ orderId: order.id, userId, quantity: qty, price, charges, realizedPnl });
    }
    return { order, changed: true, qty, price, charges };
  }, TX_OPTIONS);

  // Audit AFTER the transaction commits (see placeOrder).
  if (result.changed && result.qty > 0) {
    await audit({
      userId,
      category: "ORDER",
      action: result.order.status === "FILLED" ? "ORDER.FILLED" : "ORDER.PARTIAL_FILL",
      target: fill.orderId,
      detail: { price: result.price, qty: result.qty, charges: result.charges, mode: result.order.mode },
    });
  }
  return { order: result.order, changed: result.changed };
}

/** Moves paper cash and the (symbol, product) position. Returns gross realised P&L. */
async function bookPaperLedger(
  o: Orm,
  userId: string,
  order: Order,
  qty: number,
  price: number,
  charges: number
): Promise<number> {
  const signedQty = order.side === "BUY" ? qty : -qty;
  // The caller holds the account lock, so this read-then-write cannot race.
  const account = await o.PortfolioAccount.where({ userId }).firstOrThrow();
  await o.PortfolioAccount.where({ userId }).updateFirst({ cash: account.cash - signedQty * price - charges });
  const existing = await o.Position.where({ userId, symbol: order.symbol, product: order.product }).first();
  if (!existing) {
    await o.Position.create({ userId, symbol: order.symbol, product: order.product, quantity: signedQty, avgPrice: price });
    return 0;
  }
  const oldQty = existing.quantity;
  const sameDirection = oldQty === 0 || Math.sign(oldQty) === Math.sign(signedQty);
  const closes = oldQty !== 0 && Math.sign(oldQty) !== Math.sign(signedQty);
  const closedQty = closes ? Math.min(Math.abs(oldQty), qty) : 0;
  let grossRealized = 0;
  if (closedQty > 0) {
    grossRealized =
      oldQty > 0 ? (price - existing.avgPrice) * closedQty : (existing.avgPrice - price) * closedQty;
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
  const updatedPosition = await o.Position.where({ id: existing.id }).updateFirst({
    quantity: newQty,
    avgPrice: newAvg,
    ...(closedQty > 0 ? { realizedPnl: existing.realizedPnl + grossRealized - charges } : {}),
  });
  if (!updatedPosition) throw new Error("Position row disappeared during the ledger write");
  return grossRealized;
}

/**
 * Cancel a resting order (if allowed).
 *
 * A LIVE order becomes CANCELLED only when the broker says so. Until then the
 * returned order keeps its open status and the reconciler keeps polling it.
 */
export async function cancelOrder(user: SessionUser, orderId: string, ip: string): Promise<Order> {
  let order = await orm.Order.where({ id: orderId }).first();
  if (!order || order.userId !== user.id) throw new OrderError(404, "NOT_FOUND", "Order not found");
  if (isTerminal(order.status)) throw new OrderError(409, "TERMINAL", "Order is already final and cannot be cancelled");
  if (!canCancel(order.status)) throw new OrderError(409, "NOT_CANCELLABLE", "Order cannot be cancelled in current state");

  // Paper orders, and live orders that were never handed to the broker, exist
  // only here. Cancel exactly the state we looked at.
  if (order.mode === "PAPER" || order.status === "PENDING_SUBMIT") {
    const res = await transition(
      order.id,
      "CANCELLED",
      { brokerMessage: "Cancelled by user", finalAt: new Date() },
      [order.status]
    );
    if (!res.changed) {
      throw new OrderError(
        409,
        res.order.status === "FILLED" ? "ALREADY_FILLED" : "STATE_CHANGED",
        res.order.status === "FILLED"
          ? "The order was filled before it could be cancelled"
          : "The order changed while it was being cancelled. Refresh and try again."
      );
    }
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.CANCELLED", target: order.id, detail: { mode: order.mode }, ip });
    return res.order;
  }

  let adapter: BrokerAdapter;
  try {
    adapter = await getBrokerAdapter({ mode: order.mode, userId: order.userId });
  } catch (e) {
    throw new OrderError(409, "BROKER_NOT_READY", e instanceof Error ? e.message : "Broker is not ready");
  }
  if (!order.brokerOrderId) order = await adoptFromOrderBook(order, adapter);
  if (!order.brokerOrderId) {
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.CANCEL_FAILED", target: order.id, detail: { reason: "outcome_unknown" }, ip });
    throw new OrderError(
      409,
      "OUTCOME_UNKNOWN",
      "The broker has not confirmed whether it received this order, so it cannot be cancelled here yet. Check your broker app; reconciliation keeps looking for it."
    );
  }

  const res = await adapter.cancelOrder(order.brokerOrderId);
  // Accepted or refused, the broker's own record decides the final state: the
  // order may have filled, fully or partly, before the cancel arrived.
  const remote = await adapter.getOrder(order.brokerOrderId).catch(() => null);
  if (remote) await settleFromBroker(order, remote);
  const current = await orm.Order.where({ id: order.id }).firstOrThrow();
  if (isTerminal(current.status)) {
    await audit({ userId: user.id, category: "ORDER", action: current.status === "CANCELLED" ? "ORDER.CANCELLED" : "ORDER.CANCEL_TOO_LATE", target: order.id, detail: { mode: order.mode, status: current.status, filledQty: current.filledQty }, ip });
    return current;
  }
  if (!res.ok) {
    await audit({ userId: user.id, category: "ORDER", action: "ORDER.CANCEL_FAILED", target: order.id, detail: { message: res.message }, ip });
    throw new OrderError(502, "CANCEL_FAILED", res.message);
  }
  await audit({ userId: user.id, category: "ORDER", action: "ORDER.CANCEL_REQUESTED", target: order.id, detail: { mode: order.mode }, ip });
  const requested = await orm.Order.where({ id: order.id }).updateFirst({
    brokerMessage: "Cancel requested — waiting for the broker to confirm",
  });
  if (!requested) throw new Error("Order row disappeared while recording the cancel request");
  return requested;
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
  const stuck = await orm.Order.where((m) =>
    and(
      m.userId.eq(userId),
      m.createdAt.lt(cutoff),
      or(
        m.status.in(["PENDING_SUBMIT", "SUBMITTED"]),
        // Live resting orders fill or cancel at the broker, not locally —
        // poll them so missed fills/cancels are resolved.
        and(m.mode.eq("LIVE"), m.status.in(["ACCEPTED", "PARTIALLY_FILLED"]))
      )
    )
  ).all();
  if (stuck.length === 0) return 0;
  let fixed = 0;
  for (const order of stuck) {
    try {
      if (await reconcileOne(order)) fixed++;
    } catch (e) {
      logger.error("order_reconcile_failed", { orderId: order.id, err: String(e) });
    }
  }
  try {
    await orm.PortfolioAccount.where({ userId }).updateAll({ lastReconciledAt: new Date() });
  } catch {
    // Best effort: a failed stamp must not fail the reconcile.
  }
  return fixed;
}

const auditReconciled = (order: Order, action: string, detail: Record<string, unknown> = {}) =>
  audit({ userId: order.userId, category: "ORDER", action, target: order.id, detail });

async function reconcileOne(input: Order): Promise<boolean> {
  let order = input;

  if (order.status === "PENDING_SUBMIT") {
    // Never handed to the broker: safe to fail locally. Submission claims the
    // row out of PENDING_SUBMIT first, so the two cannot both win.
    const res = await transition(
      order.id,
      "FAILED",
      { brokerMessage: "Order never reached the broker (submission interrupted).", finalAt: new Date() },
      ["PENDING_SUBMIT"]
    );
    if (res.changed) await auditReconciled(order, "ORDER.RECONCILED_LOCAL_FAIL");
    return res.changed;
  }

  const adapter = await getBrokerAdapter({ mode: order.mode, userId: order.userId }).catch(() => null);

  // Live order with no broker id: try to adopt it from the order book.
  if (!order.brokerOrderId && order.mode === "LIVE" && adapter) {
    order = await adoptFromOrderBook(order, adapter);
  }

  if (order.brokerOrderId && adapter) {
    const remote = await adapter.getOrder(order.brokerOrderId).catch(() => null);
    if (remote) return settleFromBroker(order, remote);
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
    const res = await transition(
      order.id,
      "FAILED",
      {
        brokerMessage: resolvableNow
          ? "Paper order was interrupted before it was filled. Cash and positions did not change."
          : "Reconciliation could not confirm this order for 24h — check your broker app before acting. Do NOT resubmit blindly.",
        finalAt: new Date(),
      },
      ["SUBMITTED"]
    );
    if (res.changed) {
      await auditReconciled(order, resolvableNow ? "ORDER.RECONCILED_LOCAL_FAIL" : "ORDER.RECONCILED_UNKNOWN");
    }
    return res.changed;
  }
  return false; // keep waiting; retried on the next read / cron tick
}

/** Brings our order in line with the broker's record. Returns true if it changed. */
async function settleFromBroker(order: Order, remote: RemoteOrder): Promise<boolean> {
  const reported = remote.filledQty ?? 0;
  const filledQty = remote.status === "COMPLETE" ? reported || order.quantity : reported;
  if (filledQty > order.filledQty && !remote.avgFillPrice) {
    // Never invent a price, and never close the order while a fill is unbooked.
    logger.warn("broker_fill_without_price", { orderId: order.id, filledQty });
    return false;
  }

  const target =
    remote.status === "COMPLETE" ? "FILLED"
    : remote.status === "CANCELLED" ? "CANCELLED"
    : remote.status === "REJECTED" ? "REJECTED"
    : filledQty > 0 ? "PARTIALLY_FILLED"
    : null;

  if (!target) {
    // Resting at the broker with nothing filled.
    if (order.status !== "SUBMITTED") return false;
    const res = await transition(order.id, "ACCEPTED", { brokerMessage: remote.message ?? "Open at the broker" });
    if (res.changed) await auditReconciled(order, "ORDER.RECONCILED_OPEN");
    return res.changed;
  }

  const res = await applyFill({
    orderId: order.id,
    status: target,
    filledQty,
    avgPrice: remote.avgFillPrice ?? order.avgFillPrice ?? 0,
    brokerOrderId: order.brokerOrderId,
    brokerMessage: remote.message ?? (target === "CANCELLED" ? "Cancelled at broker" : undefined),
  });
  if (res.changed) {
    await auditReconciled(order, `ORDER.RECONCILED_${target}`, { filledQty, price: remote.avgFillPrice ?? null });
  }
  return res.changed;
}

/**
 * Finds a live order whose submission outcome was unknown in the broker's order
 * book, by the tag it was submitted with. Symbol, side and quantity alone are
 * not enough: they also match an order the user placed in the broker's own app.
 */
async function adoptFromOrderBook(order: Order, adapter: BrokerAdapter): Promise<Order> {
  const book = await adapter.getOrderBook().catch(() => []);
  const match = book.find((b) => b.tag === order.id && b.brokerOrderId);
  if (!match) return order;
  await orm.Order.where((m) => and(m.id.eq(order.id), m.brokerOrderId.isNull())).updateAll({
    brokerOrderId: match.brokerOrderId,
  });
  await auditReconciled(order, "ORDER.RECONCILED_ADOPTED", { brokerOrderId: match.brokerOrderId });
  return orm.Order.where({ id: order.id }).firstOrThrow();
}

/**
 * Paper LIMIT order matching: fills resting paper orders whose limit was
 * touched by the paper feed. Called by the cron tick for everyone, and for one
 * user when they open their portfolio or orders.
 */
export async function processPendingPaperLimits(userId?: string): Promise<number> {
  const resting = await orm.Order.where((m) =>
    and(
      m.mode.eq("PAPER"),
      m.status.eq("ACCEPTED"),
      m.orderType.eq("LIMIT"),
      ...(userId ? [m.userId.eq(userId)] : [])
    )
  )
    .orderBy((m) => m.createdAt.asc())
    .limit(100)
    .all();
  if (resting.length === 0) return 0;
  // A resting order must not fill after its owner deleted the account or while
  // their email is unverified. The kill switch pauses BUYs only: a resting SELL
  // closes a position, which stays allowed (see risk.ts).
  const owners = await orm.User.where((m) => m.id.in([...new Set(resting.map((o) => o.userId))]))
    .select("id", "killSwitch", "deletedAt", "emailVerified")
    .all();
  const ownerById = new Map(owners.map((u) => [u.id, u]));
  const fillable = resting.filter((o) => {
    const owner = ownerById.get(o.userId);
    return !!owner && !owner.deletedAt && owner.emailVerified && !(owner.killSwitch && o.side === "BUY");
  });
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
    const avgPrice = paperLimitFillPrice({ side: order.side, limitPrice: order.limitPrice }, last);
    if (!avgPrice) continue;
    try {
      const res = await applyFill({
        orderId: order.id,
        status: "FILLED",
        filledQty: order.quantity,
        avgPrice,
        brokerMessage: "Filled by paper market tick",
      });
      if (res.changed) filled++;
    } catch (e) {
      // One bad order must not stop the others.
      logger.error("paper_limit_fill_failed", { orderId: order.id, err: String(e) });
    }
  }
  return filled;
}

/**
 * Brings one user's open orders up to date before their orders or portfolio are
 * shown: resolves stuck orders, then fills paper limits the market has touched.
 * Best effort, because a failed quote must not hide the page.
 */
export async function refreshOpenOrders(userId: string): Promise<void> {
  try {
    await reconcileStuckOrders(userId);
    await processPendingPaperLimits(userId);
  } catch (e) {
    logger.error("open_orders_refresh_failed", { userId, err: String(e) });
  }
}

/** Paper fee defaults for ledger charges (matches the backtest defaults). */
export function getPaperFeeConfig(): FeeConfig {
  return {
    ...DEFAULT_FEE_CONFIG,
    slippagePct: 0.05,
    sensitivity: { ...DEFAULT_FEE_CONFIG.sensitivity, enabled: false },
  };
}

export async function ensureUserDefaults(userId: string): Promise<void> {
  await orm.PortfolioAccount.upsert({ create: { userId, cash: STARTING_CASH, startingCash: STARTING_CASH }, update: {}, conflictOn: ["userId"] });
  await orm.RiskSetting.upsert({ create: {
      userId,
      maxOrderValue: 100000,
      maxGrossExposure: 500000,
      dailyLossLimit: 50000,
      maxOrdersPerDay: 50,
    }, update: {}, conflictOn: ["userId"] });
  await orm.BrokerConnection.upsert({ create: { userId, status: "NOT_CONNECTED" }, update: {}, conflictOn: ["userId"] });
}
