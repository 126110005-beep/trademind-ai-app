import { computeMetrics, computeMonthlyReturns } from "./metrics";
import { computeCharges } from "./charges";
import { defaultParams, getStrategy } from "./strategies";
import { buildCustomStrategy, type CustomRules } from "./custom";
import type {
  BacktestMetrics,
  BacktestResult,
  Candle,
  EquityPoint,
  FeeConfig,
  RawSignal,
  SensitivityCell,
  Trade,
  WalkForwardWindow,
} from "./types";

/**
 * Core backtester. Long-only, one position at a time.
 *
 * NO LOOK-AHEAD GUARANTEE: strategy signals for bar i are computed strictly
 * from bars 0..i. Fills happen at bar i+1's OPEN, plus configurable slippage.
 * `test-engine.test.ts` mutates future data and asserts past results are
 * unchanged.
 */

interface ExecOptions {
  candles: Candle[];
  signals: RawSignal[];
  config: FeeConfig;
  initialCapital: number;
}

function execute(opts: ExecOptions): {
  equityCurve: EquityPoint[];
  trades: Trade[];
} {
  const { candles, signals, config, initialCapital } = opts;
  const byIndex = new Map<number, RawSignal>();
  for (const s of signals) byIndex.set(s.index, s);

  let cash = initialCapital;
  let position: { qty: number; entryPrice: number; entryTs: string; charges: number; entryReason: string; entryValues: Record<string, number> } | null = null;
  const trades: Trade[] = [];
  const equityCurve: EquityPoint[] = [];

  let peak = initialCapital;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const sig = byIndex.get(i - 1); // signal from previous bar → execute now at open

    // Honour the signal SIDE. The strategy's internal in-position state can
    // diverge from the executor (e.g. an entry skipped because one share is
    // unaffordable) — without the side check a later SELL signal would open a
    // long instead of closing nothing.
    if (sig && position && sig.side === "SELL") {
      // EXIT at open with slippage (sell side: slip lowers proceeds)
      const execPrice = c.open * (1 - config.slippagePct / 100);
      const charges = computeCharges(execPrice, position.qty, "SELL", config);
      const proceeds = execPrice * position.qty - charges.total;
      cash += proceeds;
      const grossPnl = (execPrice - position.entryPrice) * position.qty;
      const netPnl = grossPnl - charges.total - position.charges;
      trades.push({
        side: "LONG",
        entryTs: position.entryTs,
        entryPrice: position.entryPrice,
        exitTs: c.ts,
        exitPrice: execPrice,
        qty: position.qty,
        grossPnl,
        charges: charges.total + position.charges,
        netPnl,
        returnPct: position.entryPrice > 0 ? (netPnl / (position.entryPrice * position.qty)) * 100 : 0,
        entryReason: position.entryReason,
        exitReason: sig.reason,
        holdingDays: Math.max(1, Math.round((new Date(c.ts).getTime() - new Date(position.entryTs).getTime()) / 86400000)),
        entrySignalValues: position.entryValues,
        exitSignalValues: sig.values ?? {},
      });
      position = null;
    } else if (sig && !position && sig.side === "BUY") {
      // ENTRY at open with slippage (buy side: slip raises cost)
      const execPrice = c.open * (1 + config.slippagePct / 100);
      const budget = cash * (config.positionSizePct / 100);
      let qty = Math.max(1, Math.floor(budget / execPrice));
      let entryCharges = computeCharges(execPrice, qty, "BUY", config);
      // Charges come out of the same cash. At position sizes near 100% they do
      // not fit, so buy fewer shares instead of skipping the trade.
      while (qty > 1 && execPrice * qty + entryCharges.total > cash) {
        const excess = execPrice * qty + entryCharges.total - cash;
        qty = Math.max(1, qty - Math.ceil(excess / execPrice));
        entryCharges = computeCharges(execPrice, qty, "BUY", config);
      }
      const cost = execPrice * qty + entryCharges.total;
      if (cost <= cash) {
        cash -= cost;
        position = {
          qty,
          entryPrice: execPrice,
          entryTs: c.ts,
          charges: entryCharges.total,
          entryReason: sig.reason,
          entryValues: sig.values ?? {},
        };
      }
    }

    const markedEquity = position
      ? cash + position.qty * c.close
      : cash;
    peak = Math.max(peak, markedEquity);
    equityCurve.push({
      ts: c.ts,
      equity: markedEquity,
      drawdownPct: peak > 0 ? 1 - markedEquity / peak : 0,
      benchmark: 0, // filled in by caller
      exposure: position ? (position.qty * c.close) / Math.max(markedEquity, 1) : 0,
    });
  }

  // If still holding at the end, mark-to-market (no forced-sale charges).
  return { equityCurve, trades };
}

function buildBenchmarkCurve(
  candles: Candle[],
  initialCapital: number,
  equityCurve: EquityPoint[]
): EquityPoint[] {
  if (candles.length === 0) return equityCurve;
  const base = candles[0].close;
  return equityCurve.map((p, i) => ({
    ...p,
    benchmark: candles[i] && base > 0 ? (candles[i].close / base) * initialCapital : p.benchmark,
  }));
}

/**
 * Metrics for bars [from, to) of a full run, as if the window had started with
 * the initial capital.
 *
 * Signals only use past bars, so a window of the full run holds no look-ahead.
 * Running a strategy on the window's candles alone would start its indicators
 * cold: a 200-day average has no value for the first 200 bars, which is longer
 * than most test windows, so the strategy would simply never trade.
 */
function windowMetrics(
  run: { equityCurve: EquityPoint[]; trades: Trade[] },
  from: number,
  to: number,
  config: FeeConfig
): BacktestMetrics {
  const capital = config.initialCapital;
  const before = from > 0 ? run.equityCurve[from - 1] : null;
  const k = before && before.equity > 0 ? capital / before.equity : 1;
  const kBench = before && before.benchmark > 0 ? capital / before.benchmark : 1;
  let peak = capital;
  const curve = run.equityCurve.slice(from, to).map((p) => {
    const equity = p.equity * k;
    peak = Math.max(peak, equity);
    return { ...p, equity, benchmark: p.benchmark * kBench, drawdownPct: peak > 0 ? 1 - equity / peak : 0 };
  });
  const [first, last] = [curve[0].ts, curve[curve.length - 1].ts];
  // A trade belongs to the window it closed in.
  const trades = run.trades
    .filter((t) => t.exitTs >= first && t.exitTs <= last)
    .map((t) => ({ ...t, qty: t.qty * k, grossPnl: t.grossPnl * k, charges: t.charges * k, netPnl: t.netPnl * k }));
  return computeMetrics(curve, trades, capital, config.riskFreePct, curve);
}

function runSingle(
  candles: Candle[],
  params: Record<string, number>,
  config: FeeConfig,
  benchmarkCandles?: Candle[]
): { equityCurve: EquityPoint[]; trades: Trade[] } {
  const strat = getStrategyCached();
  const signals = strat.signals(candles, params, benchmarkCandles);
  const { equityCurve, trades } = execute({
    candles,
    signals,
    config,
    initialCapital: config.initialCapital,
  });
  const curve = buildBenchmarkCurve(benchmarkCandles ?? candles, config.initialCapital, equityCurve);
  return { equityCurve: curve, trades };
}

// Strategy instance is injected to avoid circular imports with data provider.
let currentStrategy: ReturnType<typeof getStrategy> | null = null;
function getStrategyCached() {
  return currentStrategy!;
}
export function _setStrategyForTest(s: NonNullable<ReturnType<typeof getStrategy>>) {
  currentStrategy = s;
}

export interface RunBacktestArgs {
  strategyId: string;
  symbol: string;
  label: string;
  candles: Candle[];
  benchmarkCandles?: Candle[];
  params: Record<string, number>;
  config: FeeConfig;
  dataInfo: { source: string; missingBars: number };
  /** When present, runs a no-code custom strategy instead of a built-in id. */
  customRules?: CustomRules;
}

/**
 * Public entry point. Accepts the strategy definition explicitly so the
 * engine module has zero knowledge of brokers, users or order execution.
 */
export function runBacktest(args: RunBacktestArgs): BacktestResult {
  const strategy = args.customRules ? buildCustomStrategy(args.customRules) : getStrategy(args.strategyId);
  if (!strategy) throw new Error(`Unknown strategy: ${args.strategyId}`);
  currentStrategy = strategy;

  const params = { ...defaultParams(strategy), ...args.params };
  const config = args.config;
  const warnings: string[] = [];
  const candles = args.candles;

  if (candles.length < 60) {
    throw new Error("Not enough data: need at least 60 trading days for a meaningful backtest");
  }
  if (args.dataInfo.missingBars > 0) {
    warnings.push(
      `${args.dataInfo.missingBars} expected trading days had no data and were skipped (exchange holidays are normal; other gaps reduce accuracy).`
    );
  }
  if (args.dataInfo.source.startsWith("DEMO")) {
    warnings.push(
      "Data is SIMULATED (demo dataset). Results illustrate mechanics only and say nothing about real market performance."
    );
  }
  warnings.push(
    "Historical backtests do not predict future returns. Survivorship bias may apply: the instrument list excludes companies that were delisted, so results are optimistic relative to reality."
  );

  const { equityCurve, trades } = runSingle(candles, params, config, args.benchmarkCandles);
  const metrics = computeMetrics(
    equityCurve,
    trades,
    config.initialCapital,
    config.riskFreePct,
    equityCurve
  );

  // ---- Train / test split ----
  const splitIdx = Math.floor((candles.length * config.trainTestSplitPct) / 100);
  let split = null;
  if (splitIdx > 60 && candles.length - splitIdx > 20) {
    const trainMetrics = windowMetrics({ equityCurve, trades }, 0, splitIdx, config);
    const testMetrics = windowMetrics({ equityCurve, trades }, splitIdx, candles.length, config);
    split = {
      train: trainMetrics,
      test: testMetrics,
      trainBars: splitIdx,
      testBars: candles.length - splitIdx,
      trainFrom: candles[0].ts,
      trainTo: candles[splitIdx - 1].ts,
      testFrom: candles[splitIdx].ts,
      testTo: candles[candles.length - 1].ts,
    };
    // Overfitting heuristic: strong in-sample, weak out-of-sample.
    if (
      testMetrics.totalTrades >= 3 &&
      (testMetrics.sharpe < 0.3 * trainMetrics.sharpe ||
        (trainMetrics.cagrPct > 0 && testMetrics.cagrPct < 0.3 * trainMetrics.cagrPct))
    ) {
      warnings.push(
        "Overfitting risk: out-of-sample (test window) performance is much weaker than the training window. Treat parameter optimisation with suspicion."
      );
    }
    if (testMetrics.totalTrades < 3) {
      warnings.push("Test window produced very few trades — results there are not statistically meaningful.");
    }
  } else {
    warnings.push("Dataset too short for a train/test split; only full-period results shown.");
  }

  // ---- Walk-forward ----
  const walkForward: WalkForwardWindow[] = [];
  const invested: BacktestMetrics[] = [];
  if (config.walkForward.enabled && config.walkForward.windows >= 2) {
    const windows = config.walkForward.windows;
    const testSize = Math.floor((candles.length * 0.3) / windows);
    const trainSize = Math.floor(candles.length * 0.4);
    for (let w = 0; w < windows; w++) {
      const trainStart = w * testSize;
      const trainEnd = trainStart + trainSize;
      const testEnd = Math.min(trainEnd + testSize, candles.length);
      if (testEnd - trainEnd < 15) continue;
      const m = windowMetrics({ equityCurve, trades }, trainEnd, testEnd, config);
      if (m.exposurePct > 0) invested.push(m);
      walkForward.push({
        trainFrom: candles[trainStart].ts,
        trainTo: candles[trainEnd - 1].ts,
        testFrom: candles[trainEnd].ts,
        testTo: candles[testEnd - 1].ts,
        testCagrPct: m.cagrPct,
        testSharpe: m.sharpe,
        testMaxDdPct: m.maxDrawdownPct,
        trades: m.totalTrades,
      });
    }
    if (walkForward.length > 0) {
      // A window spent in cash says nothing about whether the strategy works.
      const positive = invested.filter((m) => m.totalReturnPct > 0).length;
      if (invested.length === 0) {
        warnings.push(
          "Walk-forward check: the strategy held no position in any out-of-sample window, so this check says nothing about its robustness."
        );
      } else if (positive < invested.length / 2) {
        warnings.push(
          `Walk-forward check: only ${positive}/${invested.length} out-of-sample windows with a position were profitable. Robustness is questionable.`
        );
      }
    }
  }

  // ---- Parameter sensitivity heatmap ----
  let sensitivity: BacktestResult["sensitivity"] = null;
  const [sweepA, sweepB] = strategy.sensitivityParams;
  const sweepDefA = strategy.params.find((d) => d.key === sweepA);
  const sweepDefB = strategy.params.find((d) => d.key === sweepB);
  if (config.sensitivity.enabled && sweepDefA && sweepDefB) {
    const paramA = sweepA;
    const paramB = sweepB;
    const defA = sweepDefA;
    const defB = sweepDefB;
    const steps = config.sensitivity.steps;
    const cells: SensitivityCell[] = [];
    const roundFor = (def: { step: number }, v: number) =>
      def.step >= 1 ? Math.round(v) : Math.round(v * 100) / 100;
    for (let a = 0; a < steps; a++) {
      for (let b = 0; b < steps; b++) {
        const va = interpolate(defA.min, defA.max, a, steps);
        const vb = interpolate(defB.min, defB.max, b, steps);
        const p = {
          ...params,
          [paramA]: roundFor(defA, va),
          [paramB]: roundFor(defB, vb),
        };
        try {
          const run = runSingle(candles, p, { ...config, sensitivity: { ...config.sensitivity, enabled: false } }, args.benchmarkCandles);
          const m = computeMetrics(run.equityCurve, run.trades, config.initialCapital, config.riskFreePct, run.equityCurve);
          cells.push({ a: p[paramA], b: p[paramB], cagrPct: m.cagrPct, sharpe: m.sharpe, trades: m.totalTrades });
        } catch {
          // skip infeasible combos
        }
      }
    }
    if (cells.length > 0) {
      sensitivity = { paramA, paramB, cells };
      const cagrs = cells.map((c) => c.cagrPct);
      const spread = Math.max(...cagrs) - Math.min(...cagrs);
      if (spread > 40) {
        warnings.push(
          `High parameter sensitivity: CAGR swings ${(spread).toFixed(0)}pp across neighbouring parameter values. The headline result may be luck, not skill.`
        );
      }
    }
  }

  return {
    strategyId: strategy.id,
    symbol: args.symbol,
    label: args.label || `${strategy.name} · ${args.symbol}`,
    params,
    ...(args.customRules ? { rules: args.customRules } : {}),
    config,
    metrics,
    equityCurve,
    trades,
    monthlyReturns: computeMonthlyReturns(equityCurve),
    split,
    walkForward,
    sensitivity,
    warnings,
    dataInfo: {
      from: candles[0].ts,
      to: candles[candles.length - 1].ts,
      bars: candles.length,
      missingBars: args.dataInfo.missingBars,
      source: args.dataInfo.source,
      asOf: new Date().toISOString(),
    },
    generatedAt: new Date().toISOString(),
  };
}

function interpolate(min: number, max: number, step: number, steps: number): number {
  if (steps === 1) return min;
  return min + ((max - min) * step) / (steps - 1);
}
