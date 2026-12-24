import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const yahoo = vi.hoisted(() => ({ fetchYahooCandles: vi.fn() }));
vi.mock("@/lib/market/yahoo", async (original) => ({ ...(await original<object>()), ...yahoo }));

import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/crypto";
import { ensureRealCandles } from "@/lib/market/data";
import { placeOrder, refreshOpenOrders } from "@/lib/orders/service";
import { sharedRateLimit } from "@/lib/rate-limit";
import { runAutoPaperStrategies } from "@/lib/strategies/auto";
import { POST as webhook } from "@/app/api/webhooks/tradingview/route";
import { createUser, paperLimit, seedReliance, uniqueKey } from "./helpers";

const ctx = { params: Promise.resolve({}) };

/** The next call fails, later ones work. (vi.spyOn cannot restore Prisma's proxies.) */
function failOnce(model: object, method: string) {
  const m = model as Record<string, (...args: unknown[]) => unknown>;
  const real = m[method];
  let failed = false;
  m[method] = (...args) => {
    if (failed) return real.apply(model, args);
    failed = true;
    return Promise.reject(new Error("connection reset"));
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
    await prisma.user.update({ where: { id: user.id }, data: { webhookToken: hashToken(token) } });
    const send = async (body: Record<string, unknown>) => {
      const res = await webhook(
        new NextRequest("http://localhost/api/webhooks/tradingview", {
          method: "POST",
          body: JSON.stringify({ token, symbol: "RELIANCE", side: "BUY", ...body }),
        })
      );
      return { status: res.status, body: await res.json() };
    };
    return { user, send, orders: () => prisma.order.count({ where: { userId: user.id } }) };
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
      await prisma.order.update({ where: { id: o.id }, data: { limitPrice: 5000 } });
      return o.id;
    };
    const [a, b] = [await place(mine), await place(theirs)];
    await refreshOpenOrders(mine.id);
    expect((await prisma.order.findUnique({ where: { id: a } }))?.status).toBe("FILLED");
    expect((await prisma.order.findUnique({ where: { id: b } }))?.status).toBe("ACCEPTED");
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
    await prisma.candle.deleteMany({ where: { symbol } });
    await prisma.candle.createMany({
      data: [1, 2, 3].map((d) => ({ symbol, ts: new Date(`2026-12-0${d}`), open: 1, high: 1, low: 1, close: 1, volume: 1, source: "YAHOO_LIVE" })),
    });
    const bar = { ts: "2026-12-22", open: 5, high: 5, low: 5, close: 5, volume: 1 };

    // The same day twice breaks the unique (symbol, ts) constraint, after the delete.
    yahoo.fetchYahooCandles.mockResolvedValueOnce([bar, bar]);
    await ensureRealCandles(symbol, true);
    expect(await prisma.candle.count({ where: { symbol, close: 1 } })).toBe(3);

    yahoo.fetchYahooCandles.mockResolvedValueOnce([bar]);
    await ensureRealCandles(symbol, true);
    expect(await prisma.candle.findMany({ where: { symbol } })).toMatchObject([{ close: 5 }]);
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
    await prisma.order.update({ where: { id: order.id }, data: { limitPrice: 5000 } });
    const alert = await prisma.alert.create({ data: { userId: user.id, symbol: "RELIANCE", kind: "PRICE_ABOVE", threshold: 1 } });

    expect((await tick("cron-secret")).status).toBe(200);
    expect((await prisma.order.findUnique({ where: { id: order.id } }))?.status).toBe("FILLED");
    expect((await prisma.alert.findUnique({ where: { id: alert.id } }))?.status).toBe("TRIGGERED");

    await tick("cron-secret");
    expect(await prisma.notification.count({ where: { userId: user.id, title: "Alert: RELIANCE" } })).toBe(1);
  });
});

describe("automatic paper strategies", () => {
  /** A strategy whose entry rule matched on yesterday's candle. */
  async function strategyWithSignal() {
    const symbol = "TCS";
    const day = (n: number) => new Date(`${new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
    await prisma.savedStrategy.updateMany({ data: { autoPaper: false } });
    await prisma.instrument.upsert({ where: { symbol }, create: { symbol, name: "TCS", exchange: "NSE" }, update: {} });
    await prisma.candle.deleteMany({ where: { symbol } });
    await prisma.candle.createMany({
      data: Array.from({ length: 70 }, (_, i) => {
        const close = i === 69 ? 200 : 50;
        return { symbol, ts: day(71 - i), open: close, high: close, low: close, close, volume: 1 };
      }),
    });
    const user = await createUser();
    const rules = {
      entry: [{ left: { kind: "PRICE" }, op: "CROSSES_ABOVE", right: { kind: "CONST", value: 100 } }],
      exit: [],
    };
    const saved = await prisma.savedStrategy.create({
      data: { userId: user.id, name: "S", strategyId: "custom", symbol, paramsJson: "{}", rulesJson: JSON.stringify(rules), autoPaper: true },
    });
    return {
      orders: () => prisma.order.count({ where: { userId: user.id } }),
      barDone: async () => (await prisma.savedStrategy.findUnique({ where: { id: saved.id } }))!.lastAutoBar !== "",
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
    failOnce(prisma.portfolioAccount, "findUnique");
    expect(await runAutoPaperStrategies()).toMatchObject({ orders: 0, errors: 1 });
    expect(await s.barDone()).toBe(false);
    expect(await runAutoPaperStrategies()).toMatchObject({ orders: 1, errors: 0 });
  });

  it("do not order twice when the run stopped right after the order", async () => {
    const s = await strategyWithSignal();
    failOnce(prisma.savedStrategy, "update");
    await runAutoPaperStrategies();
    expect([await s.orders(), await s.barDone()]).toEqual([1, false]);
    await runAutoPaperStrategies();
    expect([await s.orders(), await s.barDone()]).toEqual([1, true]);
  });
});
