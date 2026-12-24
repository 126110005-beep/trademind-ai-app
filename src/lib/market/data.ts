import { db, orm } from "@/lib/prisma";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { getEnv } from "@/lib/env";
import { istShifted } from "@/lib/ist";
import { logger } from "@/lib/log";
import type { Candle } from "@/lib/engine/types";
import { DEMO_INSTRUMENTS, demoInstrumentBySymbol, generateDemoCandles } from "./demo-data";
import { demoInstrumentsInfo } from "./demo-data";
import { fetchYahooCandles, fetchYahooQuoteCached, mapLimit } from "./yahoo";
import type { InstrumentInfo, Quote } from "./types";

export { getMarketStatus } from "./market-status";
export type { MarketStatus } from "./market-status";

/**
 * Market data service.
 *
 * Default (DATA_SOURCE=yahoo): real NSE/BSE quotes and daily candles from
 * Yahoo Finance's free public chart API. Daily candles are cached in the
 * local database so backtests, alerts, charts and paper orders all read the
 * same real history. Live quotes are fetched directly with a short cache.
 *
 * DATA_SOURCE=demo keeps the old deterministic DEMO_SIMULATED dataset.
 * DATA_SOURCE=upstox uses the Upstox adapter for live quotes (see upstox.ts).
 * Every record keeps its `source` label so the UI can display provenance.
 */

export const YAHOO_SOURCE = "YAHOO_LIVE";

export function isYahooDataSource(): boolean {
  try {
    return getEnv().DATA_SOURCE === "yahoo";
  } catch {
    return false;
  }
}

/** Source label for the active market-data configuration. */
export function marketDataSourceLabel(): string {
  try {
    const ds = getEnv().DATA_SOURCE;
    if (ds === "yahoo") return YAHOO_SOURCE;
    if (ds === "upstox") return "UPSTOX_LIVE";
  } catch {
    // fall through
  }
  return "DEMO_SIMULATED";
}

/** Human label shown in API responses and UI text. */
export function marketDataSourceText(): string {
  try {
    const ds = getEnv().DATA_SOURCE;
    if (ds === "yahoo") return "Yahoo Finance (NSE/BSE, may be delayed)";
    if (ds === "upstox") return "Upstox";
  } catch {
    // fall through
  }
  return "Simulated demo data";
}

/**
 * Last trading date whose daily bar should already exist (IST).
 * Weekends roll back to Friday. Before 09:15 IST on a weekday, the previous
 * weekday is expected; after that, today is expected.
 */
function lastExpectedTradingDate(now = new Date()): string {
  const ist = istShifted(now);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const dow = d.getUTCDay();
  if (dow === 6) d.setUTCDate(d.getUTCDate() - 1);
  else if (dow === 0) d.setUTCDate(d.getUTCDate() - 2);
  else if (mins < 555) d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const lastSyncAttempt = new Map<string, number>();
const SYNC_RETRY_MS = 5 * 60 * 1000; // do not hammer Yahoo if data is missing

/**
 * Make sure the local DB has real, current daily candles for `symbol`.
 * Replaces old DEMO_SIMULATED rows on first use.
 */
export async function ensureRealCandles(symbol: string, force = false): Promise<void> {
  const latest = await orm.Candle.where({ symbol }).orderBy((m) => m.ts.desc()).first();
  const latestDate = latest?.ts.toISOString().slice(0, 10);
  const isReal = latest?.source === YAHOO_SOURCE;
  const fresh = isReal && !!latestDate && latestDate >= lastExpectedTradingDate();
  if (fresh) return;
  const attempted = lastSyncAttempt.get(symbol) ?? 0;
  if (!force && Date.now() - attempted < SYNC_RETRY_MS) return;
  lastSyncAttempt.set(symbol, Date.now());
  try {
    const candles = await fetchYahooCandles(symbol);
    if (candles.length === 0) return;
    const rows = candles.map((c) => ({
      symbol,
      ts: new Date(c.ts + "T00:00:00.000Z"),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      source: YAHOO_SOURCE,
    }));
    // One transaction: if an insert fails, the old candles must still be there.
    await db.transaction(async (tx) => {
      const o = tx.orm.public;
      await o.Candle.where({ symbol }).deleteAll();
      for (let i = 0; i < rows.length; i += 500) {
        await o.Candle.createAll(rows.slice(i, i + 500));
      }
      await o.Instrument.where({ symbol }).updateAll({ dataSource: YAHOO_SOURCE });
    });
  } catch (e) {
    logger.error("candle_refresh_failed", { symbol, err: String(e) });
    // Keep existing rows when a refresh fails; only fail when nothing is stored.
    if (!latest) throw e;
  }
}

export async function getCandles(
  symbol: string,
  opts: { limit?: number; from?: Date; to?: Date } = {}
): Promise<{ candles: Candle[]; source: string; missingBars: number }> {
  if (isYahooDataSource()) {
    await ensureRealCandles(symbol);
  }
  // Fetch newest-first so `limit` returns the most RECENT bars, then reverse
  // to chronological order below.
  let query = orm.Candle.where((m) =>
    and(
      m.symbol.eq(symbol),
      ...(opts.from ? [m.ts.gte(opts.from)] : []),
      ...(opts.to ? [m.ts.lte(opts.to)] : [])
    )
  ).orderBy((m) => m.ts.desc());
  if (opts.limit) query = query.limit(opts.limit);
  const rows = await query.all();
  rows.reverse();
  const candles: Candle[] = rows.map((r) => ({
    ts: r.ts.toISOString().slice(0, 10),
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume,
  }));
  let missingBars = 0;
  if (candles.length > 0) {
    missingBars = countMissingTradingDays(candles);
  }
  return { candles, source: rows[0]?.source ?? marketDataSourceLabel(), missingBars };
}

/** Rough gap detector: expected weekdays between first and last bar. */
export function countMissingTradingDays(candles: Candle[]): number {
  if (candles.length < 2) return 0;
  const first = new Date(candles[0].ts);
  const last = new Date(candles[candles.length - 1].ts);
  let weekdays = 0;
  const cur = new Date(first);
  while (cur <= last) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) weekdays++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  // Indian exchanges close ~14-15 days/year for holidays; the allowance scales
  // with the range so a 5-year series of clean data is not flagged as gappy.
  const spanYears = Math.max(
    (last.getTime() - first.getTime()) / 86400000 / 365.25,
    1 / 365.25
  );
  const holidays = Math.ceil(15 * spanYears);
  return Math.max(0, weekdays - candles.length - holidays);
}

export async function getInstrument(symbol: string): Promise<InstrumentInfo | null> {
  const row = await orm.Instrument.where({ symbol }).first();
  if (!row) return null;
  return {
    symbol: row.symbol,
    name: row.name,
    exchange: row.exchange,
    sector: row.sector,
    isIndex: row.isIndex,
    lotSize: row.lotSize,
    tickSize: row.tickSize,
    dataSource: row.dataSource as InstrumentInfo["dataSource"],
  };
}

export async function getInstruments(search?: string, limit = 100): Promise<InstrumentInfo[]> {
  // Escape LIKE wildcards so the search text matches literally, as `contains` did.
  const pattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await orm.Instrument.where((m) =>
    search
      ? or(m.symbol.like(pattern(search.toUpperCase())), m.name.like(pattern(search)))
      : m.symbol.isNotNull()
  )
    .orderBy((m) => m.symbol.asc())
    .limit(limit)
    .all();
  return rows.map((r) => ({
    symbol: r.symbol,
    name: r.name,
    exchange: r.exchange,
    sector: r.sector,
    isIndex: r.isIndex,
    lotSize: r.lotSize,
    tickSize: r.tickSize,
    dataSource: r.dataSource as InstrumentInfo["dataSource"],
  }));
}

async function lastCandleQuote(symbol: string): Promise<Quote | null> {
  const rows = await orm.Candle.where({ symbol }).orderBy((m) => m.ts.desc()).limit(2).all();
  if (rows.length === 0) return null;
  const last = rows[0];
  const prev = rows[1]?.close ?? last.close;
  const change = last.close - prev;
  return {
    symbol,
    lastPrice: last.close,
    change,
    changePct: prev > 0 ? (change / prev) * 100 : 0,
    dayHigh: Math.max(last.open, last.close),
    dayLow: Math.min(last.open, last.close),
    dayOpen: last.open,
    volume: last.volume,
    ts: last.ts.toISOString(),
    source: (last.source as Quote["source"]) ?? "YAHOO_LIVE",
  };
}

export async function getQuotes(symbols: string[]): Promise<Quote[]> {
  if (symbols.length === 0) return [];
  if (isYahooDataSource()) {
    // Real quotes from Yahoo Finance; fall back to the last stored candle if a
    // symbol fails so one bad ticker does not break a whole watchlist.
    const results = await mapLimit(symbols, 6, async (symbol) => {
      try {
        return await fetchYahooQuoteCached(symbol);
      } catch {
        return lastCandleQuote(symbol);
      }
    });
    return results.filter((q): q is Quote => q !== null);
  }
  const out: Quote[] = [];
  for (const symbol of symbols) {
    const inst = demoInstrumentBySymbol(symbol);
    const last = await orm.Candle.where({ symbol }).orderBy((m) => m.ts.desc()).first();
    if (!inst || !last) continue;
    const { demoQuote } = await import("./demo-data");
    out.push(demoQuote(inst, last.close));
  }
  return out;
}

export const DEMO_INSTRUMENT_COUNT = DEMO_INSTRUMENTS.length;
export { demoInstrumentsInfo, generateDemoCandles, demoInstrumentBySymbol };
