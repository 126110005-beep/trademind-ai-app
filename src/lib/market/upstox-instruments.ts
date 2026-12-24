import { gunzipSync } from "zlib";
import { logger } from "@/lib/log";

/**
 * Maps our symbols ("RELIANCE") to Upstox instrument keys ("NSE_EQ|INE002A01018")
 * and back, from the instrument file Upstox publishes every trading day:
 * https://upstox.com/developer/api-documentation/instruments/
 *
 * The file covers every NSE contract, so only the cash-equity rows are kept.
 * It is loaded on first use, which only happens for LIVE orders.
 */
const NSE_FILE = "https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz";
const REFRESH_MS = 6 * 3600_000;
const TIMEOUT_MS = 20_000;

interface InstrumentMap {
  loadedAt: number;
  keyBySymbol: Map<string, string>;
  symbolByKey: Map<string, string>;
}

let cache: InstrumentMap | null = null;
let loading: Promise<InstrumentMap> | null = null;

async function download(): Promise<InstrumentMap> {
  const res = await fetch(NSE_FILE, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Upstox instrument file returned ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  // fetch() already unpacks the body when the server marks it Content-Encoding: gzip.
  const isGzip = raw[0] === 0x1f && raw[1] === 0x8b;
  const rows = JSON.parse((isGzip ? gunzipSync(raw) : raw).toString("utf8")) as {
    segment?: string;
    instrument_type?: string;
    trading_symbol?: string;
    instrument_key?: string;
  }[];
  const map: InstrumentMap = { loadedAt: Date.now(), keyBySymbol: new Map(), symbolByKey: new Map() };
  for (const r of rows) {
    if (r.segment !== "NSE_EQ" || r.instrument_type !== "EQ" || !r.trading_symbol || !r.instrument_key) continue;
    map.keyBySymbol.set(r.trading_symbol, r.instrument_key);
    map.symbolByKey.set(r.instrument_key, r.trading_symbol);
  }
  if (map.keyBySymbol.size === 0) throw new Error("Upstox instrument file has no NSE equities");
  return map;
}

async function load(): Promise<InstrumentMap> {
  if (cache && Date.now() - cache.loadedAt < REFRESH_MS) return cache;
  loading ??= download().finally(() => {
    loading = null;
  });
  try {
    cache = await loading;
  } catch (e) {
    // Yesterday's file is still right for almost every stock.
    if (!cache) throw e;
    logger.warn("upstox_instruments_refresh_failed", { err: String(e) });
  }
  return cache;
}

/** Upstox instrument key for an NSE stock, or null when it is not tradable there. */
export async function upstoxInstrumentKey(symbol: string): Promise<string | null> {
  return (await load()).keyBySymbol.get(symbol) ?? null;
}

/** Our symbol for an Upstox row. Falls back to its trading symbol, without the series suffix. */
export async function symbolForUpstoxRow(row: {
  instrument_token?: string;
  trading_symbol?: string;
  tradingsymbol?: string;
}): Promise<string> {
  const known = row.instrument_token ? (await load()).symbolByKey.get(row.instrument_token) : undefined;
  return known ?? String(row.trading_symbol ?? row.tradingsymbol ?? "").replace(/-EQ$/, "");
}

/** Tests only. */
export function resetUpstoxInstruments(): void {
  cache = null;
  loading = null;
}
