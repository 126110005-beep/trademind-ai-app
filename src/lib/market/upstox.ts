import { getEnv } from "@/lib/env";
import { logger } from "@/lib/log";
import type { Candle } from "@/lib/engine/types";
import { getInstruments } from "./data";
import { symbolForUpstoxRow, upstoxInstrumentKey } from "./upstox-instruments";
import type {
  BrokerAdapter,
  InstrumentInfo,
  PlaceOrderRequest,
  PlaceOrderResult,
  Quote,
  RemoteHolding,
  RemoteOrder,
  RemoteOrderStatus,
  RemotePosition,
} from "./types";

/**
 * UpstoxAdapter — the real broker adapter (Upstox Developer API).
 *
 * Checked against https://upstox.com/developer/api-documentation on 2026-12-23.
 * The docs mark the v2 place and cancel endpoints as deprecated, so orders use
 * v3 on the order host; everything else is v2:
 *  - Auth dialog:   GET    /v2/login/authorization/dialog
 *  - Token:         POST   /v2/login/authorization/token
 *  - Place order:   POST   /v3/order/place   (returns data.order_ids)
 *  - Cancel:        DELETE /v3/order/cancel?order_id=...
 *  - Book:          GET    /v2/order/retrieve-all  (current day only)
 *  - Details:       GET    /v2/order/details?order_id=...
 *  - Positions:     GET    /v2/portfolio/short-term-positions
 *  - Holdings:      GET    /v2/portfolio/long-term-holdings
 *  - Funds:         GET    /v2/user/get-funds-and-margin
 *  - Quotes:        GET    /v2/market-quote/quotes?instrument_key=...
 *  - Historical:    GET    /v2/historical-candle/:instrument_key/:interval/:to_date/:from_date
 *
 * None of this has run against a real Upstox account yet. Do that before
 * enabling LIVE trading (see docs/ASSUMPTIONS.md).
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
 *  - REJECTED means the broker definitely did not take the order. Anything
 *    less certain is PENDING, and the orders service reconciles it.
 */

const BASE = "https://api.upstox.com/v2";
const ORDER_BASE = "https://api-hft.upstox.com/v3";
const READ_TIMEOUT_MS = 10_000;
const ORDER_TIMEOUT_MS = 15_000;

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
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!res.ok) {
    logger.error("upstox_token_exchange_failed", { status: res.status });
    return null;
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  return { accessToken: data.access_token, expiresInDays: data.expires_in ? data.expires_in / 86400 : 1 };
}

/** Upstox order states: https://upstox.com/developer/api-documentation/appendix/order-status/ */
export function mapUpstoxStatus(raw: string): RemoteOrderStatus {
  switch (raw.trim().toLowerCase()) {
    case "complete":
      return "COMPLETE";
    case "cancelled":
    case "cancelled after market order":
      return "CANCELLED";
    case "rejected":
      return "REJECTED";
    case "open":
      return "OPEN";
    default:
      // Every other documented state is still active, including "not cancelled"
      // and "cancel pending": the order can still fill.
      return "PENDING";
  }
}

interface UpstoxOrderRow {
  order_id?: string;
  instrument_token?: string;
  trading_symbol?: string;
  tradingsymbol?: string;
  transaction_type?: string;
  quantity?: number;
  status?: string;
  average_price?: number;
  filled_quantity?: number;
  status_message?: string;
  tag?: string | null;
}

async function toRemoteOrder(row: UpstoxOrderRow): Promise<RemoteOrder> {
  return {
    brokerOrderId: String(row.order_id ?? ""),
    // Informational only: orders are matched by broker id or tag.
    symbol: await symbolForUpstoxRow(row).catch(() => String(row.trading_symbol ?? "")),
    side: row.transaction_type === "SELL" ? "SELL" : "BUY",
    quantity: Number(row.quantity ?? 0),
    status: mapUpstoxStatus(String(row.status ?? "")),
    avgFillPrice: Number(row.average_price ?? 0) || undefined,
    filledQty: Number(row.filled_quantity ?? 0) || undefined,
    message: row.status_message || undefined,
    tag: row.tag || undefined,
  };
}

/** Upstox error bodies: { status: "error", errors: [{ errorCode, message }] }. */
function upstoxErrorText(body: unknown): string {
  const first = (body as { errors?: { message?: unknown; errorCode?: unknown }[] } | null)?.errors?.[0];
  const message = typeof first?.message === "string" ? first.message.slice(0, 200) : "";
  const code = typeof first?.errorCode === "string" ? first.errorCode : "";
  return [message, code && `(${code})`].filter(Boolean).join(" ");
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
    const res = await fetch(`${BASE}${path}`, { headers, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    if (res.status === 401) throw new UpstoxError("TOKEN_EXPIRED", "Upstox session expired — reconnect required");
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new UpstoxError("UPSTOX_ERROR", `Upstox API error ${res.status}`, text.slice(0, 300));
    }
    return (await res.json()) as T;
  }

  async instruments(): Promise<InstrumentInfo[]> {
    // The full instrument master is a large file; serve the DB copy.
    return getInstruments(undefined, 200);
  }

  async quote(symbols: string[]): Promise<Quote[]> {
    const symbolByKey = new Map<string, string>();
    for (const s of symbols) {
      const k = await upstoxInstrumentKey(s);
      if (k) symbolByKey.set(k, s);
    }
    if (symbolByKey.size === 0) return [];
    const data = await this.get<{ data?: Record<string, unknown> }>(
      `/market-quote/quotes?instrument_key=${encodeURIComponent([...symbolByKey.keys()].join(","))}`
    );
    const out: Quote[] = [];
    // Response keys look like "NSE_EQ:RELIANCE"; the instrument key is inside.
    for (const v of Object.values(data.data ?? {})) {
      const item = v as {
        instrument_token?: string;
        last_price?: number;
        net_change?: number;
        ohlc?: { open?: number; high?: number; low?: number };
        volume?: number;
      };
      const symbol = item.instrument_token ? symbolByKey.get(item.instrument_token) : undefined;
      const lastPrice = item.last_price ?? 0;
      if (!symbol || !(lastPrice > 0)) continue;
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
        source: "UPSTOX_LIVE",
      });
    }
    return out;
  }

  async candles(symbol: string, opts?: { limit?: number; from?: Date }): Promise<Candle[]> {
    const token = await upstoxInstrumentKey(symbol);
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
    // Until the request is sent, every failure is a definite "not placed".
    const notPlaced = (message: string): PlaceOrderResult => ({ brokerOrderId: null, status: "REJECTED", message });
    let token: string | null;
    try {
      token = await upstoxInstrumentKey(req.symbol);
    } catch (e) {
      logger.error("upstox_instruments_failed", { err: String(e) });
      return notPlaced("Could not load the Upstox instrument list, so the order was not sent.");
    }
    if (!token) return notPlaced(`${req.symbol} is not an NSE stock that can be traded through Upstox`);
    const headers = await this.authHeaders();
    if (!headers) return notPlaced("Not connected to Upstox");

    // From here on the broker may have the order even when we see an error.
    const unknown = (message: string): PlaceOrderResult => ({ brokerOrderId: null, status: "PENDING", message });
    let res: Response;
    try {
      res = await fetch(`${ORDER_BASE}/order/place`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          quantity: req.quantity,
          product: req.product === "DELIVERY" ? "D" : "I",
          validity: "DAY",
          price: req.orderType === "LIMIT" ? (req.limitPrice ?? 0) : 0,
          instrument_token: token,
          order_type: req.orderType,
          transaction_type: req.side,
          disclosed_quantity: 0,
          trigger_price: 0,
          // One order in, one broker id out: we track a single id per order.
          slice: false,
          ...(req.tag ? { tag: req.tag } : {}),
        }),
        signal: AbortSignal.timeout(ORDER_TIMEOUT_MS),
      });
    } catch (e) {
      logger.error("upstox_place_network_error", { err: String(e) });
      return unknown("Upstox did not answer, so it is not known whether the order was placed. Checking the order book; do not resubmit yet.");
    }
    const data = (await res.json().catch(() => null)) as { data?: { order_ids?: string[] } } | null;
    const orderId = data?.data?.order_ids?.[0];
    if (res.ok && orderId) return { brokerOrderId: String(orderId), status: "OPEN", message: "Accepted by Upstox" };
    // Validation, auth and permission errors are a definite no. Server errors,
    // timeouts, throttling and a success without an id are not.
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
      return notPlaced(`Upstox rejected the order (${res.status}). ${upstoxErrorText(data)}`.trim());
    }
    logger.error("upstox_place_unclear", { status: res.status });
    return unknown(`Upstox gave no clear answer (${res.status}), so it is not known whether the order was placed. Checking the order book; do not resubmit yet.`);
  }

  async cancelOrder(brokerOrderId: string): Promise<{ ok: boolean; message: string }> {
    const headers = await this.authHeaders();
    if (!headers) return { ok: false, message: "Not connected to Upstox" };
    const res = await fetch(`${ORDER_BASE}/order/cancel?order_id=${encodeURIComponent(brokerOrderId)}`, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(ORDER_TIMEOUT_MS),
    }).catch(() => null);
    if (!res) return { ok: false, message: "Upstox did not answer the cancel request. The order may still be open; try again." };
    if (res.ok) return { ok: true, message: "Cancel sent to Upstox" };
    const body = await res.json().catch(() => null);
    return { ok: false, message: `Upstox did not cancel the order (${res.status}). ${upstoxErrorText(body)}`.trim() };
  }

  async getOrder(brokerOrderId: string): Promise<RemoteOrder | null> {
    const data = await this.get<{ data?: UpstoxOrderRow }>(
      `/order/details?order_id=${encodeURIComponent(brokerOrderId)}`
    );
    if (!data.data?.status) return null;
    return { ...(await toRemoteOrder(data.data)), brokerOrderId };
  }

  /** Used by the reconciler to find orders whose submission outcome was unknown. */
  async getOrderBook(): Promise<RemoteOrder[]> {
    const data = await this.get<{ data?: UpstoxOrderRow[] }>("/order/retrieve-all");
    return Promise.all((data.data ?? []).map(toRemoteOrder));
  }

  async getPositions(): Promise<RemotePosition[]> {
    type Row = {
      instrument_token?: string;
      trading_symbol?: string;
      product?: string;
      quantity?: number;
      average_price?: number | null;
      buy_price?: number | null;
      last_price?: number | null;
      pnl?: number;
      realised?: number;
    };
    const data = await this.get<{ data?: Row[] }>("/portfolio/short-term-positions");
    return Promise.all(
      (data.data ?? []).map(async (row) => ({
        symbol: await symbolForUpstoxRow(row),
        product: row.product === "D" ? ("DELIVERY" as const) : row.product === "I" ? ("INTRADAY" as const) : null,
        quantity: Number(row.quantity ?? 0),
        // average_price is null for positions opened today.
        avgPrice: Number(row.average_price ?? row.buy_price ?? row.last_price ?? 0),
        pnl: Number(row.pnl ?? 0),
        realizedToday: Number(row.realised ?? 0),
      }))
    );
  }

  async getHoldings(): Promise<RemoteHolding[]> {
    type Row = {
      instrument_token?: string;
      trading_symbol?: string;
      quantity?: number;
      cnc_used_quantity?: number;
      average_price?: number;
      last_price?: number;
      pnl?: number;
    };
    const data = await this.get<{ data?: Row[] }>("/portfolio/long-term-holdings");
    return Promise.all(
      (data.data ?? []).map(async (row) => ({
        symbol: await symbolForUpstoxRow(row),
        quantity: Number(row.quantity ?? 0),
        usedQuantity: Number(row.cnc_used_quantity ?? 0),
        avgPrice: Number(row.average_price ?? 0),
        lastPrice: Number(row.last_price ?? 0),
        pnl: Number(row.pnl ?? 0),
      }))
    );
  }

  async getFunds(): Promise<{ available: number; used: number }> {
    const data = await this.get<{ data?: { equity?: { available_margin?: number; used_margin?: number } } }>(
      "/user/get-funds-and-margin"
    );
    const equity = data.data?.equity;
    if (typeof equity?.available_margin !== "number") {
      throw new UpstoxError("BAD_RESPONSE", "Upstox did not return the available margin");
    }
    return { available: equity.available_margin, used: Number(equity.used_margin ?? 0) };
  }
}

export class UpstoxError extends Error {
  constructor(public code: string, message: string, public detail?: string) {
    super(message);
  }
}

/**
 * getBrokerAdapter — PAPER always gets the simulated broker; LIVE gets the
 * user's own Upstox connection, or an error when there is none.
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
