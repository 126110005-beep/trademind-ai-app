import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const yahoo = vi.hoisted(() => ({ fetchYahooCandles: vi.fn() }));
vi.mock("@/lib/market/yahoo", async (original) => ({ ...(await original<object>()), ...yahoo }));

import { notFound, orm } from "@/lib/prisma";
import { hashToken } from "@/lib/crypto";
import { ensureRealCandles } from "@/lib/market/data";
import { placeOrder, refreshOpenOrders } from "@/lib/orders/service";
import { sharedRateLimit } from "@/lib/rate-limit";
import { runAutoPaperStrategies } from "@/lib/strategies/auto";
import { POST as webhook } from "@/app/api/webhooks/tradingview/route";
import { createUser, paperLimit, seedReliance, uniqueKey } from "./helpers";

const ctx = { params: Promise.resolve({}) };

/** The next call fails, later ones work. (vi.spyOn cannot restore Prisma's proxies.) */
// Make the next `<model>.where(...).<method>(...)` call fail once, like a dropped
// connection. Prisma 8 reaches every query through `where`, so that is the hook.
function failOnce(model: object, method: string) {
  const m = model as { where: (...args: unknown[]) => Record<string, (...a: unknown[]) => unknown> };
  const realWhere = m.where;
  let armed = true;
  m.where = (...args) => {
    const builder = realWhere.apply(model, args);
    if (!armed) return builder;
    // Override the one method on the real builder, so `this` stays a real collection.
    const realMethod = (builder as Record<string, (...a: unknown[]) => unknown>)[method];
    (builder as Record<string, unknown>)[method] = () => {
      armed = false;
      m.where = realWhere;
      (builder as Record<string, unknown>)[method] = realMethod;
      return Promise.reject(new Error("connection reset"));
    };
    return builder;
  };
}

beforeAll(async () => void (await seedReliance()));
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("TradingView webhook", () => {
  async function trader() {
    const user = await createUser();
    const token = uniqueKey();
    await ((await orm.User.where({ id: user.id }).updateFirst({ webhookToken: hashToken(token) })) ?? notFound("User"));
    const send = async (body: Record<string, unknown>) => {
      const res = await webhook(
        new NextRequest("http://localhost/api/webhooks/tradingview", {
          method: "POST",
          body: JSON.stringify({ token, symbol: "RELIANCE", side: "BUY", ...body }),
        })
      );
      return { status: res.status, body: await res.json() };
    };
    return { user, send, orders: async () => (await orm.Order.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n };
  }

  it("refuses a quantity it cannot use instead of buying the default size", async () => {
    const t = await trader();
    for (const quantity of ["0", 0, 2.5, "1,000", -5, "", 100001, true, "{{strategy.order.contracts}}"]) {
      const res = await t.send({ quantity });
      expect([quantity, res.status, res.body.error?.code]).toEqual([quantity, 400, "INVALID_QUANTITY"]);
    }
    expect(await t.orders()).toBe(0);
  });

  it("uses the quantity it was sent, and the default size only when there is none", async () => {
    const t = await trader();
    expect((await t.send({ quantity: "3" })).body).toMatchObject({ status: "FILLED", quantity: 3 });
    expect((await t.send({ qty: 2 })).body).toMatchObject({ status: "FILLED", quantity: 2 });
    expect((await t.send({})).body.quantity).toBeGreaterThan(3);
  });

  it("answers a repeated alert with the first order, even without a quantity", async () => {
    const t = await trader();
    const id = uniqueKey();
    const first = await t.send({ id });
    const again = await t.send({ id });
    expect(again.body).toMatchObject({ orderId: first.body.orderId, duplicate: true });
    expect(await t.orders()).toBe(1);
  });

  it("does not report success when an id is reused for a different order", async () => {
    const t = await trader();
    await t.send({ id: "{{timenum}}", quantity: 1 });
    const res = await t.send({ id: "{{timenum}}", quantity: 1, side: "SELL" });
    expect([res.status, res.body.error.code]).toEqual([409, "ALERT_ID_REUSED"]);
  });
});

describe("resting paper limits", () => {
  it("fill when the user looks at their orders, and only for that user", async () => {
    const [mine, theirs] = [await createUser(), await createUser()];
    const place = async (u: typeof mine) => {
      const o = await placeOrder(u, paperLimit({ quantity: 1 }), uniqueKey(), "test");
      await ((await orm.Order.where({ id: o.id }).updateFirst({ limitPrice: 5000 })) ?? notFound("Order"));
      return o.id;
    };
    const [a, b] = [await place(mine), await place(theirs)];
    await refreshOpenOrders(mine.id);
    expect((await orm.Order.where({ id: a }).first())?.status).toBe("FILLED");
    expect((await orm.Order.where({ id: b }).first())?.status).toBe("ACCEPTED");
  });
});

describe("shared rate limit", () => {
  it("counts parallel requests exactly", async () => {
    const key = uniqueKey();
    const results = await Promise.all(Array.from({ length: 20 }, () => sharedRateLimit(key, 5, 60)));
    expect(results.filter((r) => r.ok)).toHaveLength(5);
  });
});

describe("candle refresh", () => {
  it("keeps the stored history when writing the new one fails", async () => {
    const symbol = "KEEPME";
    await orm.Candle.where({ symbol }).deleteAll();
    await orm.Candle.createAll([1, 2, 3].map((d) => ({ symbol, ts: new Date(`2026-12-0${d}`), open: 1, high: 1, low: 1, close: 1, volume: 1, source: "YAHOO_LIVE" })));
    const bar = { ts: "2026-12-22", open: 5, high: 5, low: 5, close: 5, volume: 1 };

    // The same day twice breaks the unique (symbol, ts) constraint, after the delete.
    yahoo.fetchYahooCandles.mockResolvedValueOnce([bar, bar]);
    await ensureRealCandles(symbol, true);
    expect(await (await orm.Candle.where({ symbol, close: 1 }).aggregate((a) => ({ n: a.count() }))).n).toBe(3);

    yahoo.fetchYahooCandles.mockResolvedValueOnce([bar]);
    await ensureRealCandles(symbol, true);
    expect(await orm.Candle.where({ symbol }).all()).toMatchObject([{ close: 5 }]);
  });
});

describe("cron", () => {
  // Configuration is read once per process, so load a fresh copy per secret.
  async function cron(secret: string | undefined) {
    vi.resetModules();
    vi.stubEnv("CRON_SECRET", secret);
    const { GET } = await import("@/app/api/cron/tick/route");
    return (sent: string) => GET(new NextRequest("http://localhost/", { headers: { authorization: `Bearer ${sent}` } }), ctx);
  }

  it("refuses to run without the right secret", async () => {
    expect((await (await cron(undefined))("undefined")).status).toBe(503);
    expect((await (await cron("cron-secret"))("wrong")).status).toBe(401);
  });

  it("fills limits, triggers alerts once, and reports what it did", async () => {
    const tick = await cron("cron-secret");
    const user = await createUser();
    const order = await placeOrder(user, paperLimit({ quantity: 1 }), uniqueKey(), "test");
    await ((await orm.Order.where({ id: order.id }).updateFirst({ limitPrice: 5000 })) ?? notFound("Order"));
    const alert = await orm.Alert.create({ userId: user.id, symbol: "RELIANCE", kind: "PRICE_ABOVE", threshold: 1 });

    expect((await tick("cron-secret")).status).toBe(200);
    expect((await orm.Order.where({ id: order.id }).first())?.status).toBe("FILLED");
    expect((await orm.Alert.where({ id: alert.id }).first())?.status).toBe("TRIGGERED");

    await tick("cron-secret");
    expect(await (await orm.Notification.where({ userId: user.id, title: "Alert: RELIANCE" }).aggregate((a) => ({ n: a.count() }))).n).toBe(1);
  });
});

describe("automatic paper strategies", () => {
  /** A strategy whose entry rule matched on yesterday's candle. */
  async function strategyWithSignal() {
    const symbol = "TCS";
    const day = (n: number) => new Date(`${new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
    // Prisma 8 refuses a bulk write with no condition, so match the rows explicitly.
    await orm.SavedStrategy.where({ autoPaper: true }).updateAll({ autoPaper: false });
    await orm.Instrument.upsert({ create: { symbol, name: "TCS", exchange: "NSE" }, update: {}, conflictOn: ["symbol"] });
    await orm.Candle.where({ symbol }).deleteAll();
    await orm.Candle.createAll(Array.from({ length: 70 }, (_, i) => {
        const close = i === 69 ? 200 : 50;
        return { symbol, ts: day(71 - i), open: close, high: close, low: close, close, volume: 1 };
      }));
    const user = await createUser();
    const rules = {
      entry: [{ left: { kind: "PRICE" }, op: "CROSSES_ABOVE", right: { kind: "CONST", value: 100 } }],
      exit: [],
    };
    const saved = await orm.SavedStrategy.create({ userId: user.id, name: "S", strategyId: "custom", symbol, paramsJson: "{}", rulesJson: JSON.stringify(rules), autoPaper: true });
    return {
      orders: async () => (await orm.Order.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n,
      barDone: async () => (await orm.SavedStrategy.where({ id: saved.id }).first())!.lastAutoBar !== "",
    };
  }

  it("place one order per signal", async () => {
    const s = await strategyWithSignal();
    expect(await runAutoPaperStrategies()).toMatchObject({ orders: 1, errors: 0 });
    expect(await runAutoPaperStrategies()).toMatchObject({ orders: 0, errors: 0 });
    expect(await s.orders()).toBe(1);
  });

  it("try again after a run that failed before the order", async () => {
    const s = await strategyWithSignal();
    failOnce(orm.PortfolioAccount, "first");
    expect(await runAutoPaperStrategies()).toMatchObject({ orders: 0, errors: 1 });
    expect(await s.barDone()).toBe(false);
    expect(await runAutoPaperStrategies()).toMatchObject({ orders: 1, errors: 0 });
  });

  it("do not order twice when the run stopped right after the order", async () => {
    const s = await strategyWithSignal();
    failOnce(orm.SavedStrategy, "updateFirst");
    await runAutoPaperStrategies();
    expect([await s.orders(), await s.barDone()]).toEqual([1, false]);
    await runAutoPaperStrategies();
    expect([await s.orders(), await s.barDone()]).toEqual([1, true]);
  });
});
