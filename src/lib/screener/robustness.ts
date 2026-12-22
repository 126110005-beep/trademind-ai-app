export interface RobustnessRow {
  symbol: string;
  bars: number;
  totalReturnPct: number;
  cagrPct: number;
  maxDrawdownPct: number;
  sharpe: number;
  trades: number;
  winRatePct: number;
}

export interface RobustnessSummary {
  analyzedSymbols: number;
  positiveReturnSymbols: number;
  medianCagrPct: number;
  medianMaxDrawdownPct: number;
  worstMaxDrawdownPct: number;
}

export function summarizeRobustness(rows: RobustnessRow[]): RobustnessSummary {
  if (rows.length === 0) throw new RangeError("At least one backtest result is required.");
  const metrics = rows.flatMap((row) => [row.totalReturnPct, row.cagrPct, row.maxDrawdownPct]);
  if (!metrics.every(Number.isFinite)) throw new RangeError("Backtest results must contain finite performance metrics.");

  return {
    analyzedSymbols: rows.length,
    positiveReturnSymbols: rows.filter((row) => row.totalReturnPct > 0).length,
    medianCagrPct: median(rows.map((row) => row.cagrPct)),
    medianMaxDrawdownPct: median(rows.map((row) => row.maxDrawdownPct)),
    worstMaxDrawdownPct: Math.max(...rows.map((row) => row.maxDrawdownPct)),
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}
