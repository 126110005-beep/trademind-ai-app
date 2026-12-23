import { getEnv } from "@/lib/env";
import { logger } from "@/lib/log";
import type { Candle } from "@/lib/engine/types";
import { getInstruments } from "./data";
import type {
  BrokerAdapter,
  InstrumentInfo,
  PlaceOrderRequest,
  PlaceOrderResult,
  Quote,
  RemoteHolding,
  RemoteOrder,
  RemotePosition,
} from "./types";

/**
 * UpstoxAdapter — the real broker adapter (Upstox Developer API v2).
 *
 * Endpoint sources (verified against https://upstox.com/developer/api-documentation,
 * accessed 2026-12-20):
 *  - Auth dialog:   GET https://api.upstox.com/v2/login/authorization/dialog
 *  - Token:         POST https://api.upstox.com/v2/login/authorization/token
 *                   (code, client_id, client_secret, redirect_uri, grant_type=authorization_code)
 *  - Place order:   POST /v2/order/place  (quantity, product D/I, validity DAY,
 *                   price, instrument_token "NSE_EQ|ISIN", order_type MARKET/LIMIT,
 *                   transaction_type BUY/SELL)
 *  - Historical:    GET /v2/historical-candle/:instrument_key/:interval/:to_date/:from_date
 *                   (interval: 1minute, 30minute, day, week, month)
 *
 * The following follow the same v2 conventions and MUST be re-verified
 * against current docs before enabling LIVE trading (tracked in
 * docs/ASSUMPTIONS.md):
 *  - Cancel:  DELETE /v2/order/cancel?order_id=...
 *  - Book:    GET    /v2/order/retrieve-all
 *  - Details: GET    /v2/order/details?order_id=...
 *  - Positions: GET  /v2/portfolio/short-term-positions
 *  - Holdings: GET   /v2/portfolio/long-term-holdings
 *  - Funds:   GET    /v2/user/get-funds-and-margin
 *  - Quotes:  GET    /v2/market-quote/quotes?instrument_key=...
 *
 * HARD RULES ENFORCED HERE:
 *  - Access tokens arrive via the official OAuth login flow only; they are
 *    encrypted (AES-256-GCM) by the caller before storage. This adapter
 *    receives the decrypted token in memory per request and never persists
 *    or logs it.
 *  - Upstox access tokens expire daily at ~3:30 AM IST; the UI surfaces a
 *    reconnect flow (broker page) and all calls fail honestly on 401.
 *  - Orders are only placed when the caller (orders service) has already
 *    validated: live-trading enabled + user confirmed + risk limits ok.
 */

const BASE = "https://api.upstox.com/v2";

export function upstoxAuthorizeUrl(state: string): string | null {
  const env = getEnv();
  if (!env.UPSTOX_CLIENT_ID || !env.UPSTOX_REDIRECT_URI) return null;
  const u = new URL(`${BASE}/login/authorization/dialog`);
  u.searchParams.set("client_id", env.UPSTOX_CLIENT_ID);
  u.searchParams.set("redirect_uri", env.UPSTOX_REDIRECT_URI);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("state", state);
  return u.toString();
}

export async function exchangeUpstoxToken(code: string): Promise<{
  accessToken: string;
  expiresInDays: number;
} | null> {
  const env = getEnv();
  if (!env.UPSTOX_CLIENT_ID || !env.UPSTOX_CLIENT_SECRET || !env.UPSTOX_REDIRECT_URI) {
    return null;
  }
  const body = new URLSearchParams({
    code,
    client_id: env.UPSTOX_CLIENT_ID,
    client_secret: env.UPSTOX_CLIENT_SECRET,
    redirect_uri: env.UPSTOX_REDIRECT_URI,
    grant_type: "authorization_code",
  });
  const res = await fetch(`${BASE}/login/authorization/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
  });
  if (!res.ok) {
    logger.error("upstox_token_exchange_failed", { status: res.status });
    return null;
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  return { accessToken: data.access_token, expiresInDays: data.expires_in ? data.expires_in / 86400 : 1 };
}

/** "RELIANCE" → instrument token via our instrument map (NSE_EQ|ISIN). */
async function instrumentToken(symbol: string): Promise<string | null> {
  // Demo DB keeps a mapping column for real adapters; when using Upstox the
  // instrument master CSV from Upstox should be imported (see DEPLOY.md).
  const row = await prismaInstrumentToken(symbol);
  return row;
}

// Indirection so this module does not import prisma at module top level in
// environments where only the adapter interface is consumed.
let prismaInstrumentTokenFn: (symbol: string) => Promise<string | null> = async () => null;
export function setUpstoxInstrumentTokenResolver(fn: (symbol: string) => Promise<string | null>) {
  prismaInstrumentTokenFn = fn;
}
async function prismaInstrumentToken(symbol: string): Promise<string | null> {
  return prismaInstrumentTokenFn(symbol);
}

export class UpstoxAdapter implements BrokerAdapter {
  readonly id = "UPSTOX";
  readonly name = "Upstox";
  readonly mode = "LIVE" as const;
  readonly dataSource = "UPSTOX_LIVE" as const;

  constructor(private accessToken: () => Promise<string | null>) {}

  private async authHeaders(): Promise<HeadersInit | null> {
    const token = await this.accessToken();
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };
  }

  private async get<T>(path: string): Promise<T> {
    const headers = await this.authHeaders();
    if (!headers) throw new UpstoxError("NO_TOKEN", "Not connected to Upstox");
    const res = await fetch(`${BASE}${path}`, { headers });
    if (res.status === 401) throw new UpstoxError("TOKEN_EXPIRED", "Upstox session expired — reconnect required");
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new UpstoxError("UPSTOX_ERROR", `Upstox API error ${res.status}`, text.slice(0, 300));
    }
    return (await res.json()) as T;
  }

  async instruments(): Promise<InstrumentInfo[]> {
    // The full instrument master is a large CSV; serve the DB copy.
    return getInstruments(undefined, 200);
  }

  async quote(symbols: string[]): Promise<Quote[]> {
    // Resolve instrument keys, then batch market-quote call.
    const keys: string[] = [];
    for (const s of symbols) {
      const k = await instrumentToken(s);
      if (k) keys.push(k);
    }
    if (keys.length === 0) return [];
    const data = await this.get<{ data: Record<string, unknown> }>(
      `/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`
    );
    const out: Quote[] = [];
    for (const [key, v] of Object.entries(data.data ?? {})) {
      const item = v as {
        last_price?: number;
        net_change?: number;
        ohlc?: { open?: number; high?: number; low?: number };
        volume?: number;
        market_status?: string;
      };
      const symbol = key.split("|")[0]?.replace("NSE_EQ:", "") ?? key;
      const lastPrice = item.last_price ?? 0;
      const change = item.net_change ?? 0;
      const prevClose = lastPrice - change;
      out.push({
        symbol,
        lastPrice,
        change,
        changePct: prevClose > 0 ? (change / prevClose) * 100 : 0,
        dayHigh: item.ohlc?.high ?? 0,
        dayLow: item.ohlc?.low ?? 0,
        dayOpen: item.ohlc?.open ?? 0,
        volume: item.volume ?? 0,
        ts: new Date().toISOString(),
        source: item.market_status === "open" ? "UPSTOX_LIVE" : "UPSTOX_DELAYED",
      });
    }
    return out;
  }

  async candles(symbol: string, opts?: { limit?: number; from?: Date }): Promise<Candle[]> {
    const token = await instrumentToken(symbol);
    if (!token) throw new UpstoxError("NO_INSTRUMENT", `No instrument token for ${symbol}`);
    const to = new Date();
    const defaultFrom = new Date(to.getTime() - 400 * 86400000);
    const from = opts?.from && opts.from < to ? opts.from : defaultFrom;
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    type CandleResp = { data?: { candles?: (string | number)[][] } };
    const data = await this.get<CandleResp>(
      `/historical-candle/${encodeURIComponent(token)}/day/${fmt(to)}/${fmt(from)}`
    );
    const rows = data.data?.candles ?? [];
    const candles: Candle[] = rows
      .map((r) => ({
        ts: String(r[0]).slice(0, 10),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]) || 0,
      }))
      .sort((a, b) => a.ts.localeCompare(b.ts))
      .slice(-(opts?.limit ?? 750));
    return candles;
  }

  async placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const token = await instrumentToken(req.symbol);
    if (!token) return { brokerOrderId: null, status: "REJECTED", message: `No instrument token for ${req.symbol}` };
    const headers = await this.authHeaders();
    if (!headers) return { brokerOrderId: null, status: "REJECTED", message: "Not connected to Upstox" };
    const body = {
      quantity: req.quantity,
      product: req.product === "DELIVERY" ? "D" : "I",
      validity: "DAY",
      price: req.orderType === "LIMIT" ? (req.limitPrice ?? 0) : 0,
      instrument_token: token,
      order_type: req.orderType,
      transaction_type: req.side,
      disclosed_quantity: 0,
      trigger_price: 0,
    };
    let res: Response;
    try {
      res = await fetch(`${BASE}/order/place`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      // Network failure: the order status is UNKNOWN. We must NOT fabricate
      // success or blindly retry — the orders service reconciles first.
      logger.error("upstox_place_network_error", { err: String(e) });
      return { brokerOrderId: null, status: "PENDING", message: "Broker unreachable — reconciliation required" };
    }
    const data = (await res.json().catch(() => ({}))) as {
      data?: { order_id?: string };
      errors?: unknown;
    };
    if (!res.ok) {
      return {
        brokerOrderId: null,
        status: "REJECTED",
        message: `Upstox rejected order (${res.status}). Check the order ticket and try again.`,
      };
    }
    return {
      brokerOrderId: data.data?.order_id ?? null,
      status: "OPEN",
      message: "Accepted by Upstox",
    };
  }

  async cancelOrder(brokerOrderId: string): Promise<{ ok: boolean; message: string }> {
    const headers = await this.authHeaders();
    if (!headers) return { ok: false, message: "Not connected to Upstox" };
    const res = await fetch(`${BASE}/order/cancel?order_id=${encodeURIComponent(brokerOrderId)}`, {
      method: "DELETE",
      headers,
    }).catch(() => null);
    if (!res) return { ok: false, message: "Broker unreachable — will reconcile" };
    return res.ok
      ? { ok: true, message: "Cancel sent to Upstox" }
      : { ok: false, message: `Upstox cancel failed (${res.status})` };
  }

  async getOrder(brokerOrderId: string): Promise<RemoteOrder | null> {
    try {
      const data = await this.get<{ data?: Record<string, unknown> }>(
        `/order/details?order_id=${encodeURIComponent(brokerOrderId)}`
      );
      const d = data.data ?? {};
      const status = String(d.status ?? "");
      return {
        brokerOrderId,
        symbol: String(d.tradingsymbol ?? ""),
        side: d.transaction_type === "SELL" ? "SELL" : "BUY",
        quantity: Number(d.quantity ?? 0),
        status:
          status === "complete" ? "COMPLETE" :
          status === "cancelled" ? "CANCELLED" :
          status === "rejected" ? "REJECTED" :
          status === "open" ? "OPEN" : "PENDING",
        avgFillPrice: Number(d.average_price ?? 0) || undefined,
        filledQty: Number(d.filled_quantity ?? 0) || undefined,
        message: typeof d.status_message === "string" ? d.status_message : undefined,
      };
    } catch {
      return null;
    }
  }

  async getOrderBook(): Promise<RemoteOrder[]> {
    // GET /order/retrieve-all — used by the reconciler to match orders whose
    // submission outcome was unknown. Re-verify against current docs before
    // enabling LIVE trading (docs/ASSUMPTIONS.md).
    try {
      const data = await this.get<{ data?: Record<string, unknown>[] }>("/order/retrieve-all");
      return (data.data ?? []).map((row) => {
        const o = row as {
          order_id?: string;
          tradingsymbol?: string;
          transaction_type?: string;
          quantity?: number;
          status?: string;
          average_price?: number;
          filled_quantity?: number;
          status_message?: string;
        };
        const s = String(o.status ?? "");
        return {
          brokerOrderId: String(o.order_id ?? ""),
          symbol: String(o.tradingsymbol ?? ""),
          side: o.transaction_type === "SELL" ? "SELL" : "BUY",
          quantity: Number(o.quantity ?? 0),
          status:
            s === "complete" ? "COMPLETE" :
            s === "cancelled" ? "CANCELLED" :
            s === "rejected" ? "REJECTED" :
            s === "open" ? "OPEN" : "PENDING",
          avgFillPrice: Number(o.average_price ?? 0) || undefined,
          filledQty: Number(o.filled_quantity ?? 0) || undefined,
          message: typeof o.status_message === "string" ? o.status_message : undefined,
        } as RemoteOrder;
      });
    } catch {
      return [];
    }
  }

  async getPositions(): Promise<RemotePosition[]> {
    const data = await this.get<{ data?: Record<string, unknown>[] }>("/portfolio/short-term-positions");
    return (data.data ?? []).map((p) => {
      const row = p as { tradingsymbol?: string; quantity?: number; average_price?: number; pnl?: number };
      return {
        symbol: String(row.tradingsymbol ?? ""),
        quantity: Number(row.quantity ?? 0),
        avgPrice: Number(row.average_price ?? 0),
        pnl: Number(row.pnl ?? 0),
      };
    });
  }

  async getHoldings(): Promise<RemoteHolding[]> {
    const data = await this.get<{ data?: Record<string, unknown>[] }>("/portfolio/long-term-holdings");
    return (data.data ?? []).map((h) => {
      const row = h as { tradingsymbol?: string; quantity?: number; average_price?: number; last_price?: number; pnl?: number };
      return {
        symbol: String(row.tradingsymbol ?? ""),
        quantity: Number(row.quantity ?? 0),
        avgPrice: Number(row.average_price ?? 0),
        lastPrice: Number(row.last_price ?? 0),
        pnl: Number(row.pnl ?? 0),
      };
    });
  }

  async getFunds(): Promise<{ available: number; used: number }> {
    const data = await this.get<{ data?: Record<string, number> }>("/user/get-funds-and-margin");
    const d = data.data ?? {};
    return {
      available: Number(d.available_margin ?? d.equity_cash ?? 0),
      used: Number(d.utilised_margin ?? 0),
    };
  }
}

export class UpstoxError extends Error {
  constructor(public code: string, message: string, public detail?: string) {
    super(message);
  }
}

/**
 * getBrokerAdapter — resolves the adapter for a user's connection.
 * Falls back to MockBroker whenever Upstox is not connected/credentials absent.
 */
export async function getBrokerAdapter(
  opts: { mode?: "PAPER" | "LIVE"; userId?: string } = {}
): Promise<BrokerAdapter> {
  const mode = opts.mode ?? "PAPER";
  if (mode === "LIVE") {
    const env = getEnv();
    if (!env.UPSTOX_CLIENT_ID || !env.UPSTOX_CLIENT_SECRET || !env.UPSTOX_REDIRECT_URI) {
      throw new UpstoxError("NOT_CONFIGURED", "Upstox is not configured on this server");
    }
    const userId = opts.userId;
    if (!userId) throw new UpstoxError("NO_USER", "Live broker adapter needs the owning user");
    const { prisma } = await import("@/lib/prisma");
    const { openToken } = await import("@/lib/crypto");
    // Only the calling user's own connection is ever used.
    const conn = await prisma.brokerConnection.findUnique({ where: { userId } });
    if (
      !conn ||
      conn.broker !== "UPSTOX" ||
      conn.status !== "CONNECTED" ||
      !conn.tokenCipher ||
      !conn.tokenIv ||
      !conn.tokenTag
    ) {
      throw new UpstoxError("BROKER_NOT_CONNECTED", "Connect your Upstox account before placing live orders");
    }
    const token = openToken({ cipher: conn.tokenCipher, iv: conn.tokenIv, tag: conn.tokenTag });
    return new UpstoxAdapter(async () => token);
  }
  // Paper orders always execute on the simulated broker, never on a real one.
  const { MockBroker } = await import("./mock-broker");
  return new MockBroker();
}

// Keep unused imports referenced for type-only consumers
export type { RemoteOrder, RemotePosition, RemoteHolding };
