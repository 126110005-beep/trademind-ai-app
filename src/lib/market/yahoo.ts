import type { Candle } from "../engine/types";
import type { Quote } from "./types";

/**
 * Free real market data from Yahoo Finance's public chart API.
 * No API key or account is needed. NSE symbols use the ".NS" suffix,
 * BSE indices and NSE indices use their Yahoo ticker codes.
 * Quotes can be delayed by a few minutes; every record is labelled YAHOO_LIVE.
 */

const BASE = "https://query1.finance.yahoo.com/v8/finance/chart";
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "application/json,text/plain,*/*",
};
const IST_SECONDS = 19800; // +05:30

const TICKER_OVERRIDES: Record<string, string> = {
  NIFTY50: "^NSEI",
  BANKNIFTY: "^NSEBANK",
  SENSEX: "^BSESN",
  ZOMATO: "ETERNAL.NS", // Zomato renamed to Eternal in 2025
  TATAMOTORS: "TMPV.NS", // Tata Motors demerged; passenger vehicle entity listed as TMPV
};

export function yahooTicker(symbol: string): string {
  return TICKER_OVERRIDES[symbol] ?? `${symbol}.NS`;
}

interface YahooQuoteArrays {
  open?: (number | null)[];
  high?: (number | null)[];
  low?: (number | null)[];
  close?: (number | null)[];
  volume?: (number | null)[];
}

interface YahooChartResult {
  meta?: Record<string, unknown>;
  timestamp?: number[];
  indicators?: { quote?: YahooQuoteArrays[] };
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

async function fetchChartOnce(ticker: string, range: string, interval: string): Promise<YahooChartResult> {
  const url = `${BASE}/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`Yahoo Finance responded ${res.status} for ${ticker}`);
    const json = (await res.json()) as {
      chart?: { result?: YahooChartResult[]; error?: { description?: string } };
    };
    const result = json?.chart?.result?.[0];
    if (!result) {
      throw new Error(json?.chart?.error?.description ?? `No data from Yahoo Finance for ${ticker}`);
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchChart(ticker: string, range: string, interval: string): Promise<YahooChartResult> {
  try {
    return await fetchChartOnce(ticker, range, interval);
  } catch (e) {
    // 404 means the ticker does not exist; retrying will not help.
    if (e instanceof Error && e.message.includes("404")) throw e;
    await new Promise((r) => setTimeout(r, 800));
    return fetchChartOnce(ticker, range, interval);
  }
}

/** Daily OHLCV candles, oldest first, dates in IST. */
export async function fetchYahooCandles(symbol: string, days = 1300): Promise<Candle[]> {
  const range = days >= 1000 ? "5y" : days >= 450 ? "2y" : days >= 200 ? "1y" : "6mo";
  const result = await fetchChart(yahooTicker(symbol), range, "1d");
  const ts = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const byDate = new Map<string, Candle>();
  for (let i = 0; i < ts.length; i++) {
    const open = num(q.open?.[i]);
    const high = num(q.high?.[i]);
    const low = num(q.low?.[i]);
    const close = num(q.close?.[i]);
    if (open == null || high == null || low == null || close == null) continue;
    const date = new Date((ts[i] + IST_SECONDS) * 1000).toISOString().slice(0, 10);
    byDate.set(date, {
      ts: date,
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
      volume: Math.round(num(q.volume?.[i]) ?? 0),
    });
  }
  return [...byDate.values()].sort((a, b) => a.ts.localeCompare(b.ts));
}

/** Latest real quote for one symbol. */
export async function fetchYahooQuote(symbol: string): Promise<Quote> {
  const result = await fetchChart(yahooTicker(symbol), "1d", "1d");
  const m = result.meta ?? {};
  const q = result.indicators?.quote?.[0] ?? {};
  const last = (result.timestamp?.length ?? 0) - 1;
  const price = num(m.regularMarketPrice) ?? (last >= 0 ? num(q.close?.[last]) : undefined);
  if (price == null) throw new Error(`No live quote from Yahoo Finance for ${symbol}`);
  const prev =
    num(m.chartPreviousClose) ??
    num(m.previousClose) ??
    (last > 0 ? num(q.close?.[last - 1]) : undefined) ??
    price;
  const dayOpen = num(m.regularMarketOpen) ?? (last >= 0 ? num(q.open?.[last]) : undefined) ?? price;
  const dayHigh = num(m.regularMarketDayHigh) ?? (last >= 0 ? num(q.high?.[last]) : undefined) ?? price;
  const dayLow = num(m.regularMarketDayLow) ?? (last >= 0 ? num(q.low?.[last]) : undefined) ?? price;
  const volume =
    num(m.regularMarketVolume) ?? (last >= 0 ? num(q.volume?.[last]) : undefined) ?? 0;
  const marketTime = num(m.regularMarketTime);
  const change = price - prev;
  return {
    symbol,
    lastPrice: price,
    change,
    changePct: prev > 0 ? (change / prev) * 100 : 0,
    dayHigh,
    dayLow,
    dayOpen,
    volume: Math.round(volume),
    ts: marketTime ? new Date(marketTime * 1000).toISOString() : new Date().toISOString(),
    source: "YAHOO_LIVE",
  };
}

const quoteCache = new Map<string, { at: number; quote: Quote }>();
const QUOTE_TTL_MS = 15_000;

/** Cached quote fetch: many widgets poll the same symbols every few seconds. */
export async function fetchYahooQuoteCached(symbol: string): Promise<Quote> {
  const hit = quoteCache.get(symbol);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) return hit.quote;
  const quote = await fetchYahooQuote(symbol);
  quoteCache.set(symbol, { at: Date.now(), quote });
  return quote;
}

/** Run async work over many items with a fixed concurrency limit. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}
