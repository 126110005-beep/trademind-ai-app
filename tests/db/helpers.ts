import { vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { sealToken } from "@/lib/crypto";
import { getQuotes } from "@/lib/market/data";
import { resetUpstoxInstruments } from "@/lib/market/upstox-instruments";
import { ensureUserDefaults, type PlaceOrderInput } from "@/lib/orders/service";
import type { SessionUser } from "@/lib/auth/session";

let seq = 0;
export const uniqueKey = () => `test-${Date.now()}-${++seq}-${Math.random().toString(36).slice(2)}`;

export async function createUser(over: { killSwitch?: boolean } = {}): Promise<SessionUser> {
  const u = await prisma.user.create({
    data: { email: `${uniqueKey()}@test.local`, emailVerified: true, ...over },
  });
  await ensureUserDefaults(u.id);
  return { ...u, riskAcknowledgedAt: null };
}

/** Gives RELIANCE one candle and returns its current demo price. */
export async function seedReliance(): Promise<number> {
  await prisma.instrument.upsert({
    where: { symbol: "RELIANCE" },
    create: { symbol: "RELIANCE", name: "Reliance Industries", exchange: "NSE" },
    update: {},
  });
  const ts = new Date("2026-12-22T00:00:00Z");
  await prisma.candle.upsert({
    where: { symbol_ts: { symbol: "RELIANCE", ts } },
    create: { symbol: "RELIANCE", ts, open: 1300, high: 1300, low: 1300, close: 1300, volume: 1 },
    update: {},
  });
  return (await getQuotes(["RELIANCE"]))[0].lastPrice;
}

export const paperMarket = (over: Partial<PlaceOrderInput> = {}): PlaceOrderInput => ({
  symbol: "RELIANCE",
  side: "BUY",
  quantity: 10,
  orderType: "MARKET",
  product: "DELIVERY",
  mode: "PAPER",
  ...over,
});
/** Far below the market, so it rests until a test fills it. */
export const paperLimit = (over: Partial<PlaceOrderInput> = {}): PlaceOrderInput =>
  paperMarket({ orderType: "LIMIT", limitPrice: 100, ...over });

export async function connectUpstox(userId: string): Promise<void> {
  const t = sealToken("access-token");
  await prisma.brokerConnection.update({
    where: { userId },
    data: { status: "CONNECTED", tokenCipher: t.cipher, tokenIv: t.iv, tokenTag: t.tag },
  });
}

/** Lets the reconciler pick up an order now; it skips orders younger than 60s. */
export async function ageOrder(id: string, ms = 5 * 60_000): Promise<void> {
  await prisma.order.update({ where: { id }, data: { createdAt: new Date(Date.now() - ms) } });
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const RELIANCE_KEY = "NSE_EQ|INE002A01018";

export interface FakeUpstox {
  place: (body: Record<string, unknown>) => Response | Promise<Response>;
  cancel: () => Response | Promise<Response>;
  book: unknown[];
  details: Record<string, unknown> | null;
  funds: number;
  holdings: unknown[];
  positions: unknown[];
  calls: string[];
}

/** Replaces fetch with a small in-memory Upstox. Change its fields mid-test. */
export function fakeUpstox(over: Partial<FakeUpstox> = {}): FakeUpstox {
  resetUpstoxInstruments();
  const api: FakeUpstox = {
    place: () => json({ status: "success", data: { order_ids: ["B1"] } }),
    cancel: () => json({ status: "success", data: { order_id: "B1" } }),
    book: [],
    details: null,
    funds: 1_000_000,
    holdings: [],
    positions: [],
    calls: [],
    ...over,
  };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    api.calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname.endsWith("/NSE.json.gz")) {
      return json([
        { segment: "NSE_EQ", instrument_type: "EQ", trading_symbol: "RELIANCE", instrument_key: RELIANCE_KEY },
        { segment: "NSE_FO", instrument_type: "FUT", trading_symbol: "RELIANCE FUT", instrument_key: "NSE_FO|1" },
      ]);
    }
    if (url.pathname === "/v3/order/place") return api.place(JSON.parse(String(init?.body)));
    if (url.pathname === "/v3/order/cancel") return api.cancel();
    if (url.pathname === "/v2/order/retrieve-all") return json({ data: api.book });
    if (url.pathname === "/v2/order/details") return api.details ? json({ data: api.details }) : json({}, 404);
    if (url.pathname === "/v2/user/get-funds-and-margin") {
      return json({ data: { equity: { available_margin: api.funds, used_margin: 0 } } });
    }
    if (url.pathname === "/v2/portfolio/long-term-holdings") return json({ data: api.holdings });
    if (url.pathname === "/v2/portfolio/short-term-positions") return json({ data: api.positions });
    throw new Error(`Unexpected request: ${url}`);
  });
  return api;
}
