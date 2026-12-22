import { rsi, sma } from "@/lib/engine/indicators";
import type { ScreenerHistory } from "./csv";

export interface ScreenerFilters {
  closeAboveSma20: boolean;
  rsiBelow: number | null;
}

export interface ScreenerMatch {
  symbol: string;
  date: string;
  close: number;
  sma20: number | null;
  rsi14: number | null;
  candles: number;
}

export interface ScreenerResult {
  matches: ScreenerMatch[];
  insufficientHistory: number;
}

export function screenHistories(
  histories: ScreenerHistory[],
  filters: ScreenerFilters
): ScreenerResult {
  if (
    filters.rsiBelow !== null &&
    (!Number.isFinite(filters.rsiBelow) || filters.rsiBelow <= 0 || filters.rsiBelow >= 100)
  ) {
    throw new RangeError("RSI threshold must be greater than 0 and less than 100.");
  }

  const matches: ScreenerMatch[] = [];
  let insufficientHistory = 0;

  for (const history of histories) {
    const closes = history.candles.map((candle) => candle.close);
    const lastIndex = closes.length - 1;
    if (lastIndex < 0) continue;

    const smaValues = sma(closes, 20);
    const rsiValues = rsi(closes, 14);
    const latestSma = smaValues[lastIndex];
    const latestRsi = rsiValues[lastIndex];
    const needsSma = filters.closeAboveSma20;
    const needsRsi = filters.rsiBelow !== null;

    if ((needsSma && !Number.isFinite(latestSma)) || (needsRsi && !Number.isFinite(latestRsi))) {
      insufficientHistory++;
      continue;
    }
    if (needsSma && closes[lastIndex] <= latestSma) continue;
    if (filters.rsiBelow !== null && latestRsi >= filters.rsiBelow) continue;

    matches.push({
      symbol: history.symbol,
      date: history.candles[lastIndex].ts,
      close: closes[lastIndex],
      sma20: Number.isFinite(latestSma) ? latestSma : null,
      rsi14: Number.isFinite(latestRsi) ? latestRsi : null,
      candles: closes.length,
    });
  }

  return { matches, insufficientHistory };
}
