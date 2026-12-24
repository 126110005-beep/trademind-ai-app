import type { Candle } from "./types";

/**
 * Lines a benchmark up date-for-date with a symbol: for each symbol bar, the
 * latest benchmark bar on or before that date. Series from Yahoo cover different
 * ranges per ticker, so comparing them by index compares unrelated dates.
 */
export function alignBenchmarkToSymbol(symbolCandles: Candle[], benchmark: Candle[]): Candle[] {
  if (benchmark.length === 0) return [];
  const sorted = [...benchmark].sort((a, b) => a.ts.localeCompare(b.ts));
  const out: Candle[] = [];
  let j = 0;
  let current = sorted[0];
  for (const c of symbolCandles) {
    while (j < sorted.length && sorted[j].ts <= c.ts) {
      current = sorted[j];
      j++;
    }
    out.push({ ...current, ts: c.ts });
  }
  return out;
}
