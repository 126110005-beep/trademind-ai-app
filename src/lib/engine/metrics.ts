import type {
  BacktestMetrics,
  EquityPoint,
  MonthlyReturn,
  Trade,
} from "./types";

const TRADING_DAYS = 252;

export function computeMetrics(
  equityCurve: EquityPoint[],
  trades: Trade[],
  initialCapital: number,
  riskFreePct: number,
  benchmarkCurve: EquityPoint[]
): BacktestMetrics {
  const n = equityCurve.length;
  const finalEquity = n > 0 ? equityCurve[n - 1].equity : initialCapital;
  const totalReturnPct = ((finalEquity - initialCapital) / initialCapital) * 100;

  const years = n > 1 ? n / TRADING_DAYS : 1;
  const cagrPct =
    finalEquity > 0 && years > 0
      ? (Math.pow(finalEquity / initialCapital, 1 / Math.max(years, 1e-9)) - 1) * 100
      : -100;

  let maxDd = 0;
  for (const p of equityCurve) maxDd = Math.max(maxDd, p.drawdownPct);

  // daily returns
  const returns: number[] = [];
  for (let i = 1; i < n; i++) {
    if (equityCurve[i - 1].equity > 0) {
      returns.push(equityCurve[i].equity / equityCurve[i - 1].equity - 1);
    }
  }
  const mean = returns.length ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const variance = returns.length > 1
    ? returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1)
    : 0;
  const std = Math.sqrt(variance);
  const volAnn = std * Math.sqrt(TRADING_DAYS);

  const rfDaily = riskFreePct / 100 / TRADING_DAYS;
  const excess = returns.map((r) => r - rfDaily);
  const meanEx = excess.length ? excess.reduce((a, b) => a + b, 0) / excess.length : 0;
  const sharpe = std > 0 ? (meanEx / std) * Math.sqrt(TRADING_DAYS) : 0;

  // Averaged over ALL days: dividing by the losing days only would score a
  // strategy with one bad day as badly as one that loses every day.
  const downsideVar = returns.length > 1
    ? returns.reduce((a, b) => a + Math.min(0, b - rfDaily) ** 2, 0) / returns.length
    : 0;
  const downsideDev = Math.sqrt(downsideVar);
  const sortino = downsideDev > 0 ? (meanEx / downsideDev) * Math.sqrt(TRADING_DAYS) : 0;

  const wins = trades.filter((t) => t.netPnl > 0);
  const losses = trades.filter((t) => t.netPnl <= 0);
  const winRatePct = trades.length ? (wins.length / trades.length) * 100 : 0;
  const grossProfit = wins.reduce((a, t) => a + t.netPnl, 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + t.netPnl, 0));
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  const tradedValue = trades.reduce(
    (a, t) => a + t.entryPrice * t.qty + t.exitPrice * t.qty,
    0
  );
  const turnoverX = initialCapital > 0 ? tradedValue / initialCapital : 0;

  const exposureDays = equityCurve.filter((p) => p.exposure > 0.01).length;
  const exposurePct = n > 0 ? (exposureDays / n) * 100 : 0;

  const avgHoldingDays = trades.length
    ? trades.reduce((a, t) => a + t.holdingDays, 0) / trades.length
    : 0;

  const monthly = computeMonthlyReturns(equityCurve);
  const monthVals = monthly.map((m) => m.returnPct);
  const bestMonthPct = monthVals.length ? Math.max(...monthVals) : 0;
  const worstMonthPct = monthVals.length ? Math.min(...monthVals) : 0;

  let benchCagr = 0;
  let benchMaxDd = 0;
  if (benchmarkCurve.length > 1) {
    const first = benchmarkCurve[0].benchmark;
    const bf = benchmarkCurve[benchmarkCurve.length - 1].benchmark;
    // indexed series starts at `first` (≈ initial capital); use the RATIO
    const ratio = first > 0 ? bf / first : 1;
    benchCagr = (Math.pow(ratio, 1 / Math.max(benchmarkCurve.length / TRADING_DAYS, 1e-9)) - 1) * 100;
    // Drawdown of the benchmark's own indexed series. NOTE: rows of
    // benchmarkCurve also carry the STRATEGY's drawdownPct — reading that
    // field here made the "NIFTY max DD" metric mirror the strategy's own
    // drawdown instead.
    let benchPeak = benchmarkCurve[0].benchmark;
    for (const p of benchmarkCurve) {
      benchPeak = Math.max(benchPeak, p.benchmark);
      if (benchPeak > 0) benchMaxDd = Math.max(benchMaxDd, 1 - p.benchmark / benchPeak);
    }
    benchMaxDd *= 100;
  }

  const totalCharges = trades.reduce((a, t) => a + t.charges, 0);

  // Extra trade statistics
  const avgWin = wins.length ? grossProfit / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const netTotal = trades.reduce((a, t) => a + t.netPnl, 0);
  const expectancy = trades.length ? netTotal / trades.length : 0;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 999 : 0;
  let maxConsecutiveLosses = 0;
  let streak = 0;
  for (const t of trades) {
    if (t.netPnl < 0) {
      streak++;
      maxConsecutiveLosses = Math.max(maxConsecutiveLosses, streak);
    } else {
      streak = 0;
    }
  }
  const calmar = maxDd > 0 ? cagrPct / (maxDd * 100) : 0;

  return {
    totalReturnPct,
    cagrPct,
    maxDrawdownPct: maxDd * 100,
    volatilityAnnPct: volAnn * 100,
    sharpe,
    sortino,
    winRatePct,
    profitFactor: Number.isFinite(profitFactor) ? profitFactor : 999,
    totalTrades: trades.length,
    turnoverX,
    exposurePct,
    avgHoldingDays,
    bestMonthPct,
    worstMonthPct,
    benchmarkCagrPct: benchCagr,
    benchmarkMaxDdPct: benchMaxDd,
    alphaPct: cagrPct - benchCagr,
    totalCharges,
    finalEquity,
    expectancy,
    avgWin,
    avgLoss,
    payoffRatio,
    maxConsecutiveLosses,
    calmar,
  };
}

export function computeMonthlyReturns(curve: EquityPoint[]): MonthlyReturn[] {
  const out: MonthlyReturn[] = [];
  if (curve.length === 0) return out;
  // Month return = last equity of the month / prior month close - 1. The first
  // month is measured from the starting equity. The FINAL month must be
  // flushed after the loop (the old code only pushed a month when the next one
  // began, so the last month was always missing).
  let base = curve[0].equity;
  let currentKey = "";
  let monthEnd = base;
  let year = 0;
  let month = 0;
  for (const p of curve) {
    const d = new Date(p.ts);
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    if (key !== currentKey) {
      if (currentKey && base > 0) {
        out.push({ year, month: month + 1, returnPct: (monthEnd / base - 1) * 100 });
        base = monthEnd;
      }
      currentKey = key;
      year = d.getUTCFullYear();
      month = d.getUTCMonth();
    }
    monthEnd = p.equity;
  }
  if (currentKey && base > 0) {
    out.push({ year, month: month + 1, returnPct: (monthEnd / base - 1) * 100 });
  }
  return out;
}
