import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { notFound, orm } from "@/lib/prisma";
import {
  applyFill,
  cancelOrder,
  placeOrder,
  processPendingPaperLimits,
  reconcileStuckOrders,
} from "@/lib/orders/service";
import {
  ageOrder,
  connectUpstox,
  createUser,
  fakeUpstox,
  json,
  paperLimit,
  paperMarket,
  RELIANCE_KEY,
  seedReliance,
  uniqueKey,
} from "./helpers";

const IP = "127.0.0.1";
let price = 0;
beforeAll(async () => {
  price = await seedReliance();
});
afterEach(() => vi.unstubAllGlobals());

const cashOf = async (userId: string) => (await orm.PortfolioAccount.where({ userId }).firstOrThrow()).cash;
const positionOf = (userId: string) => orm.Position.where({ userId, symbol: "RELIANCE" }).first();
const reload = (id: string) => orm.Order.where({ id }).include("fills").firstOrThrow();

describe("paper ledger under concurrency", () => {
  it("books a fill once when two requests report it at the same time", async () => {
    for (let i = 0; i < 20; i++) {
      const user = await createUser();
      const order = await placeOrder(user, paperLimit(), uniqueKey(), IP);
      const fill = { orderId: order.id, status: "FILLED" as const, filledQty: 10, avgPrice: 100 };
      const results = await Promise.all([applyFill(fill), applyFill(fill), applyFill(fill)]);

      expect(results.filter((r) => r.changed)).toHaveLength(1);
      expect((await reload(order.id)).fills).toHaveLength(1);
      expect((await positionOf(user.id))?.quantity).toBe(10);
      expect(await cashOf(user.id)).toBeCloseTo(1_000_000 - 1000 - results[0].order.charges, 6);
    }
  });

  it("keeps parallel buys within the exposure limit and never overspends", async () => {
    const user = await createUser();
    await ((await orm.RiskSetting.where({ userId: user.id }).updateFirst({ maxGrossExposure: 500_000 })) ?? notFound("RiskSetting"));
    const quantity = Math.floor(90_000 / price);
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => placeOrder(user, paperMarket({ quantity }), uniqueKey(), IP))
    );
    const placed = results.filter((r) => r.status === "fulfilled").length;
    const position = await positionOf(user.id);

    expect(placed).toBe(5);
    expect(position!.quantity * position!.avgPrice).toBeLessThanOrEqual(500_000);
    expect(await cashOf(user.id)).toBeGreaterThan(500_000);
  });

  it("never lets parallel buys take cash below zero", async () => {
    const user = await createUser();
    await ((await orm.PortfolioAccount.where({ userId: user.id }).updateFirst({ cash: 200_000 })) ?? notFound("PortfolioAccount"));
    const quantity = Math.floor(90_000 / price);
    await Promise.allSettled(
      Array.from({ length: 8 }, () => placeOrder(user, paperMarket({ quantity }), uniqueKey(), IP))
    );
    expect(await cashOf(user.id)).toBeGreaterThanOrEqual(0);
    expect((await positionOf(user.id))?.quantity).toBe(quantity * 2);
  });

  it("does not sell the same shares twice", async () => {
    const user = await createUser();
    await placeOrder(user, paperMarket({ quantity: 10 }), uniqueKey(), IP);
    const sells = await Promise.allSettled(
      Array.from({ length: 5 }, () => placeOrder(user, paperMarket({ side: "SELL", quantity: 10 }), uniqueKey(), IP))
    );
    expect(sells.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await positionOf(user.id))?.quantity).toBe(0);
  });

  it("ends either filled or cancelled, never both, when a cancel races a fill", async () => {
    for (let i = 0; i < 40; i++) {
      const user = await createUser();
      const order = await placeOrder(user, paperLimit(), uniqueKey(), IP);
      await Promise.allSettled([
        cancelOrder(user, order.id, IP),
        applyFill({ orderId: order.id, status: "FILLED", filledQty: 10, avgPrice: 100 }),
      ]);
      const final = await reload(order.id);
      const held = (await positionOf(user.id))?.quantity ?? 0;
      expect({ status: final.status, fills: final.fills.length, held }).toEqual(
        final.status === "FILLED"
          ? { status: "FILLED", fills: 1, held: 10 }
          : { status: "CANCELLED", fills: 0, held: 0 }
      );
    }
  });
});

describe("placing orders", () => {
  it("returns the first order for a repeated key and refuses to reuse the key for another order", async () => {
    const user = await createUser();
    const key = uniqueKey();
    const [a, b] = await Promise.all([
      placeOrder(user, paperLimit(), key, IP),
      placeOrder(user, paperLimit(), key, IP),
    ]);
    expect(a.id).toBe(b.id);
    expect(await (await orm.Order.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n).toBe(1);
    await expect(placeOrder(user, paperLimit({ side: "SELL" }), key, IP)).rejects.toMatchObject({
      code: "IDEMPOTENCY_MISMATCH",
    });
  });

  it("does not let a delivery holding cover an intraday sell", async () => {
    const user = await createUser();
    await placeOrder(user, paperMarket(), uniqueKey(), IP);
    await expect(
      placeOrder(user, paperMarket({ side: "SELL", product: "INTRADAY" }), uniqueKey(), IP)
    ).rejects.toMatchObject({ code: "RISK_BLOCKED" });
  });

  it("sizes a market order with the market price, not a stray limit price", async () => {
    const user = await createUser();
    const quantity = Math.ceil(150_000 / price); // above the default max order value
    await expect(
      placeOrder(user, paperMarket({ quantity, limitPrice: 1 }), uniqueKey(), IP)
    ).rejects.toMatchObject({ code: "RISK_BLOCKED" });
  });

  it("lets a user with the kill switch on sell what they hold, but not buy or auto-trade", async () => {
    const user = await createUser();
    await placeOrder(user, paperMarket(), uniqueKey(), IP);
    const stopped = { ...user, killSwitch: true };
    const sell = paperMarket({ side: "SELL", quantity: 5 });

    await expect(placeOrder(stopped, paperMarket(), uniqueKey(), IP)).rejects.toMatchObject({ code: "RISK_BLOCKED" });
    await expect(placeOrder(stopped, { ...sell, automated: true }, uniqueKey(), IP)).rejects.toMatchObject({
      code: "RISK_BLOCKED",
    });
    expect((await placeOrder(stopped, sell, uniqueKey(), IP)).status).toBe("FILLED");
  });

  it("lets a user sell a position worth more than the order limit or after the daily loss limit", async () => {
    const user = await createUser();
    await placeOrder(user, paperMarket({ quantity: 10 }), uniqueKey(), IP);
    await ((await orm.RiskSetting.where({ userId: user.id }).updateFirst({ maxOrderValue: 1000, dailyLossLimit: 1 })) ?? notFound("RiskSetting"));
    await expect(placeOrder(user, paperMarket({ quantity: 1 }), uniqueKey(), IP)).rejects.toMatchObject({
      code: "RISK_BLOCKED",
    });
    expect((await placeOrder(user, paperMarket({ side: "SELL" }), uniqueKey(), IP)).status).toBe("FILLED");
  });
});

describe("resting paper limits", () => {
  it("fills one user's touched limits and leaves other users alone", async () => {
    const [mine, other] = [await createUser(), await createUser()];
    const a = await placeOrder(mine, paperLimit(), uniqueKey(), IP);
    const b = await placeOrder(other, paperLimit(), uniqueKey(), IP);
    // Moves the limit above the market, as if the price had dropped to it.
    await orm.Order.where((m) => m.id.in([a.id, b.id])).updateAll({ limitPrice: price * 2 });

    expect(await processPendingPaperLimits(mine.id)).toBe(1);
    expect((await reload(a.id)).status).toBe("FILLED");
    expect((await reload(b.id)).status).toBe("ACCEPTED");
  });

  it("with the kill switch on, holds buys but still fills sells", async () => {
    const user = await createUser();
    await placeOrder(user, paperMarket(), uniqueKey(), IP);
    const sell = await placeOrder(user, paperLimit({ side: "SELL", limitPrice: price * 5 }), uniqueKey(), IP);
    const buy = await placeOrder(user, paperLimit(), uniqueKey(), IP);
    await ((await orm.Order.where({ id: sell.id }).updateFirst({ limitPrice: 1 })) ?? notFound("Order"));
    await ((await orm.Order.where({ id: buy.id }).updateFirst({ limitPrice: price * 2 })) ?? notFound("Order"));
    await ((await orm.User.where({ id: user.id }).updateFirst({ killSwitch: true })) ?? notFound("User"));

    await processPendingPaperLimits(user.id);
    expect((await reload(sell.id)).status).toBe("FILLED");
    expect((await reload(buy.id)).status).toBe("ACCEPTED");
  });
});

describe("live orders (fake Upstox)", () => {
  const live = (over = {}) => paperLimit({ mode: "LIVE", ...over });
  async function liveUser() {
    const user = await createUser();
    await connectUpstox(user.id);
    return user;
  }
  const latest = (userId: string) => orm.Order.where({ userId }).orderBy((m) => m.createdAt.desc()).firstOrThrow();

  it.each([
    ["503", () => json({}, 503)],
    ["429", () => json({}, 429)],
    ["200 without an order id", () => json({ status: "success", data: {} })],
    ["a dropped connection", () => Promise.reject(new Error("socket hang up"))],
  ])("treats %s as an unknown outcome, not a rejection", async (_name, place) => {
    const user = await liveUser();
    fakeUpstox({ place });
    await expect(placeOrder(user, live(), uniqueKey(), IP)).rejects.toMatchObject({ code: "BROKER_UNKNOWN" });
    expect((await latest(user.id)).status).toBe("SUBMITTED");
  });

  it("treats a 400 as a rejection and passes on the broker's reason", async () => {
    const user = await liveUser();
    fakeUpstox({ place: () => json({ errors: [{ errorCode: "UDAPI1054", message: "The 'product' is invalid" }] }, 400) });
    await expect(placeOrder(user, live(), uniqueKey(), IP)).rejects.toMatchObject({
      code: "BROKER_REJECTED",
      message: expect.stringContaining("The 'product' is invalid"),
    });
    expect((await latest(user.id)).status).toBe("REJECTED");
  });

  it("refuses to cancel an order the broker never confirmed, then finds it by tag and books the fill", async () => {
    const user = await liveUser();
    const api = fakeUpstox({ place: () => json({}, 503) });
    await placeOrder(user, live(), uniqueKey(), IP).catch(() => undefined);
    const order = await latest(user.id);
    await expect(cancelOrder(user, order.id, IP)).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    expect((await reload(order.id)).status).toBe("SUBMITTED");

    const row = { instrument_token: RELIANCE_KEY, transaction_type: "BUY", quantity: 10, status: "complete", average_price: 99.5, filled_quantity: 10 };
    // Same stock, side and size, but placed in the broker's own app.
    api.book = [{ ...row, order_id: "MANUAL", tag: null }];
    api.details = { ...row, order_id: "MANUAL" };
    await ageOrder(order.id);
    await reconcileStuckOrders(user.id);
    expect(await reload(order.id)).toMatchObject({ status: "SUBMITTED", brokerOrderId: null });

    api.book.push({ ...row, order_id: "OURS", tag: order.id });
    api.details = { ...row, order_id: "OURS" };
    await reconcileStuckOrders(user.id);
    const final = await reload(order.id);
    expect(final).toMatchObject({ status: "FILLED", brokerOrderId: "OURS", filledQty: 10, avgFillPrice: 99.5 });
    expect(final.fills).toHaveLength(1);
    expect(await cashOf(user.id)).toBe(1_000_000); // live trades never touch paper cash
  });

  it("keeps the filled part when the rest of an order is cancelled", async () => {
    const user = await liveUser();
    const api = fakeUpstox();
    const order = await placeOrder(user, live(), uniqueKey(), IP);
    expect(order).toMatchObject({ status: "ACCEPTED", brokerOrderId: "B1" });
    await ageOrder(order.id);

    const row = { order_id: "B1", transaction_type: "BUY", quantity: 10 };
    api.details = { ...row, status: "open", average_price: 100, filled_quantity: 4 };
    await reconcileStuckOrders(user.id);
    await reconcileStuckOrders(user.id); // reported again: nothing new to book
    expect(await reload(order.id)).toMatchObject({ status: "PARTIALLY_FILLED", filledQty: 4 });

    api.details = { ...row, status: "cancelled", average_price: 101, filled_quantity: 6 };
    const cancelled = await cancelOrder(user, order.id, IP);
    expect(cancelled).toMatchObject({ status: "CANCELLED", filledQty: 6, avgFillPrice: 101 });
    const fills = (await reload(order.id)).fills;
    expect(fills.map((f) => f.quantity).sort()).toEqual([2, 4]);
    expect(fills.reduce((a, f) => a + f.quantity * f.price, 0)).toBeCloseTo(606, 6);
  });

  it("leaves an order open until the broker confirms the cancel", async () => {
    const user = await liveUser();
    const api = fakeUpstox({ details: { order_id: "B1", status: "cancel pending", quantity: 10 } });
    const order = await placeOrder(user, live(), uniqueKey(), IP);
    expect((await cancelOrder(user, order.id, IP)).status).toBe("ACCEPTED");
    api.details = { order_id: "B1", status: "cancelled", quantity: 10 };
    await ageOrder(order.id);
    await reconcileStuckOrders(user.id);
    expect((await reload(order.id)).status).toBe("CANCELLED");
  });

  it("checks live orders against broker funds and holdings, not the paper account", async () => {
    const user = await liveUser();
    const api = fakeUpstox({ funds: 500 });
    await expect(placeOrder(user, live(), uniqueKey(), IP)).rejects.toMatchObject({ code: "RISK_BLOCKED" });

    await placeOrder(user, paperMarket(), uniqueKey(), IP); // paper shares must not count
    const sell = live({ side: "SELL" });
    await expect(placeOrder(user, sell, uniqueKey(), IP)).rejects.toMatchObject({ code: "RISK_BLOCKED" });

    api.holdings = [{ instrument_token: RELIANCE_KEY, trading_symbol: "RELIANCE-EQ", quantity: 15, cnc_used_quantity: 5, average_price: 90 }];
    expect((await placeOrder(user, sell, uniqueKey(), IP)).status).toBe("ACCEPTED");
  });

  it("does not send an order when the broker account cannot be read", async () => {
    const user = await liveUser();
    const api = fakeUpstox();
    vi.stubGlobal("fetch", async (url: string) => {
      api.calls.push(url);
      return json({}, 500);
    });
    await expect(placeOrder(user, live(), uniqueKey(), IP)).rejects.toMatchObject({ code: "BROKER_ACCOUNT_UNAVAILABLE" });
    expect(await (await orm.Order.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n).toBe(0);
  });

  it("sends our order id as the tag and the instrument key from the Upstox file", async () => {
    const user = await liveUser();
    let sent: Record<string, unknown> = {};
    fakeUpstox({
      place: (body) => {
        sent = body;
        return json({ data: { order_ids: ["B9"] } });
      },
    });
    const order = await placeOrder(user, live(), uniqueKey(), IP);
    expect(sent).toMatchObject({ tag: order.id, instrument_token: RELIANCE_KEY, product: "D", quantity: 10, price: 100 });
  });
});
