import { describe, expect, it } from "vitest";
import { runBacktest } from "@/lib/engine/backtest";
import { DEFAULT_FEE_CONFIG } from "@/lib/engine/types";
import { summarizeRobustness, type RobustnessRow } from "@/lib/screener/robustness";

const row = (symbol: string, totalReturnPct: number, cagrPct: number, maxDrawdownPct: number): RobustnessRow => ({
  symbol,
  bars: 100,
  totalReturnPct,
  cagrPct,
  maxDrawdownPct,
  sharpe: 0.5,
  trades: 4,
  winRatePct: 50,
});

describe("cross-symbol robustness summary", () => {
  it("reports medians, positive outcomes and the worst drawdown without ranking symbols", () => {
    expect(summarizeRobustness([
      row("A", 10, 8, 12),
      row("B", -4, -3, 28),
      row("C", 6, 5, 18),
    ])).toEqual({
      analyzedSymbols: 3,
      positiveReturnSymbols: 2,
      medianCagrPct: 5,
      medianMaxDrawdownPct: 18,
      worstMaxDrawdownPct: 28,
    });
  });

  it("rejects empty or non-finite results", () => {
    expect(() => summarizeRobustness([])).toThrow(/At least one/);
    expect(() => summarizeRobustness([row("A", 1, Number.NaN, 2)])).toThrow(/finite/);
  });

  it("runs a built-in strategy over user-supplied daily candles without a market API", () => {
    const candles = Array.from({ length: 100 }, (_, index) => {
      const close = 100 + index * 0.15 + Math.sin(index / 4) * 3;
      return {
        ts: new Date(Date.UTC(2024, 0, index + 1)).toISOString().slice(0, 10),
        open: close,
        high: close + 1,
        low: close - 1,
        close,
        volume: 1_000,
      };
    });
    const result = runBacktest({
      strategyId: "rsi_mean_reversion",
      symbol: "TEST",
      label: "local test",
      candles,
      params: {},
      config: {
        ...DEFAULT_FEE_CONFIG,
        sensitivity: { ...DEFAULT_FEE_CONFIG.sensitivity, enabled: false },
        walkForward: { ...DEFAULT_FEE_CONFIG.walkForward, enabled: false },
      },
      dataInfo: { source: "USER_SUPPLIED_CSV", missingBars: 0 },
    });

    expect(result.dataInfo.source).toBe("USER_SUPPLIED_CSV");
    expect(Number.isFinite(result.metrics.totalReturnPct)).toBe(true);
    expect(Number.isFinite(result.metrics.maxDrawdownPct)).toBe(true);
  });
});
