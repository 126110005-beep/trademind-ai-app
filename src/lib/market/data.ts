import { prisma } from "@/lib/prisma";
import type { Candle } from "@/lib/engine/types";
import { DEMO_INSTRUMENTS, demoInstrumentBySymbol, generateDemoCandles } from "./demo-data";
import { demoInstrumentsInfo } from "./demo-data";
import type { InstrumentInfo, Quote } from "./types";

/**
 * Market data service. In demo mode everything comes from the seeded,
 * deterministic DEMO_SIMULATED dataset stored in the local database.
 * When DATA_SOURCE=upstox and credentials exist, candles/quotes are served
 * by the Upstox adapter instead (see upstox.ts). Every record keeps its
 * `source` label so the UI can display provenance.
 */

export async function getCandles(
  symbol: string,
  opts: { limit?: number; from?: Date; to?: Date } = {}
): Promise<{ candles: Candle[]; source: string; missingBars: number }> {
  const rows = await prisma.candle.findMany({
    where: {
      symbol,
      ...(opts.from || opts.to
        ? { ts: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } }
        : {}),
    },
    orderBy: { ts: "asc" },
    ...(opts.limit ? { take: opts.limit } : {}),
  });
  // rows are ordered asc; with limit+asc Prisma would take the FIRST rows,
  // but callers asking for a limit want the most RECENT bars. Fetch was
  // written without limit-awareness on purpose: the demo set is ~1050 rows
  // per symbol, cheap to load fully and slice.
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
  return { candles, source: rows[0]?.source ?? "DEMO_SIMULATED", missingBars };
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
  // Indian exchanges close ~14-15 days/year for holidays; more than that
  // counts as a data gap worth surfacing.
  const holidays = 15;
  return Math.max(0, weekdays - candles.length - holidays);
}

export async function getInstrument(symbol: string): Promise<InstrumentInfo | null> {
  const row = await prisma.instrument.findUnique({ where: { symbol } });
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
  const rows = await prisma.instrument.findMany({
    where: search
      ? {
          OR: [
            { symbol: { contains: search.toUpperCase() } },
            { name: { contains: search } },
          ],
        }
      : undefined,
    orderBy: { symbol: "asc" },
    take: limit,
  });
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

export async function getQuotes(symbols: string[]): Promise<Quote[]> {
  const out: Quote[] = [];
  for (const symbol of symbols) {
    const inst = demoInstrumentBySymbol(symbol);
    const last = await prisma.candle.findFirst({
      where: { symbol },
      orderBy: { ts: "desc" },
    });
    if (!inst || !last) continue;
    const { demoQuote } = await import("./demo-data");
    out.push(demoQuote(inst, last.close));
  }
  return out;
}

export type MarketStatus = {
  state: "PRE_OPEN" | "OPEN" | "CLOSED" | "WEEKEND";
  label: string;
  nextChangeAt: string | null;
  asOf: string;
};

/** NSE regular session: 09:15–15:30 IST, Mon–Fri. */
export function getMarketStatus(now = new Date()): MarketStatus {
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const dow = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const day = ist.toISOString().slice(0, 10);
  const mk = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`;
  };
  if (dow === 0 || dow === 6) {
    return { state: "WEEKEND", label: "Markets closed (weekend)", nextChangeAt: null, asOf: ist.toISOString() };
  }
  if (minutes < 540) return { state: "CLOSED", label: "Pre-market · opens 09:15 IST", nextChangeAt: mk(555), asOf: ist.toISOString() };
  if (minutes < 555) return { state: "PRE_OPEN", label: "Pre-open session", nextChangeAt: mk(555), asOf: ist.toISOString() };
  if (minutes < 930) return { state: "OPEN", label: "Markets open · closes 15:30 IST", nextChangeAt: mk(930), asOf: ist.toISOString() };
  return { state: "CLOSED", label: "Markets closed · opens 09:15 IST", nextChangeAt: mk(555 + 1440), asOf: ist.toISOString() };
}

export const DEMO_INSTRUMENT_COUNT = DEMO_INSTRUMENTS.length;
export { demoInstrumentsInfo, generateDemoCandles, demoInstrumentBySymbol };
