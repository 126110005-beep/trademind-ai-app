/** Engine types — pure data structures, no execution or broker imports. */

export interface Candle {
  ts: string; // ISO date (daily bar)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
  help: string;
}

export interface RawSignal {
  index: number; // candle index where the signal CONDITION was met
  side: "BUY" | "SELL";
  reason: string; // plain-English explanation shown in "why did it trade?"
  values?: Record<string, number>; // indicator values at signal time
}

export interface StrategyDef {
  id: string;
  name: string;
  tagline: string;
  plainEnglish: string;
  howItWorks: string[];
  risks: string[];
  params: ParamDef[];
  /** Signals are computed on data up to and including bar i; execution
   *  always happens at the OPEN of bar i+1. This is the core no-look-ahead
   *  guarantee, verified by a dedicated test. */
  signals(
    candles: Candle[],
    params: Record<string, number>,
    benchmark?: Candle[]
  ): RawSignal[];
  /** The two params swept in the sensitivity heatmap. */
  sensitivityParams: [string, string];
}

export interface ChargeBreakdown {
  brokerage: number;
  stt: number;
  exchangeFee: number;
  sebiFee: number;
  gst: number;
  stampDuty: number;
  total: number;
}

export interface FeeConfig {
  initialCapital: number;
  positionSizePct: number;
  slippagePct: number;
  /** Per order: the percentage, but never more than the flat amount. */
  brokerage: { flatPerOrder: number; pctPerOrder: number };
  stt: { deliveryBuy: number; deliverySell: number; intradaySell: number };
  exchangeFeePct: number;
  sebiFeePerCrore: number;
  gstPct: number;
  stampDutyPct: number;
  product: "DELIVERY" | "INTRADAY";
  benchmark: string;
  riskFreePct: number;
  trainTestSplitPct: number;
  walkForward: { enabled: boolean; windows: number };
  sensitivity: { enabled: boolean; steps: number };
}

export const DEFAULT_FEE_CONFIG: FeeConfig = {
  initialCapital: 1000000,
  positionSizePct: 95,
  slippagePct: 0.1,
  brokerage: { flatPerOrder: 20, pctPerOrder: 0.03 },
  stt: { deliveryBuy: 0.1, deliverySell: 0.1, intradaySell: 0.025 },
  exchangeFeePct: 0.00297,
  sebiFeePerCrore: 10,
  gstPct: 18,
  stampDutyPct: 0.015,
  product: "DELIVERY",
  benchmark: "NIFTY50",
  riskFreePct: 6,
  trainTestSplitPct: 70,
  walkForward: { enabled: false, windows: 3 },
  sensitivity: { enabled: true, steps: 5 },
};

export interface Trade {
  side: "LONG";
  entryTs: string;
  entryPrice: number; // execution price incl. slippage
  exitTs: string;
  exitPrice: number;
  qty: number;
  grossPnl: number;
  charges: number;
  netPnl: number;
  returnPct: number;
  entryReason: string;
  exitReason: string;
  holdingDays: number;
  entrySignalValues: Record<string, number>;
  exitSignalValues: Record<string, number>;
}

export interface EquityPoint {
  ts: string;
  equity: number;
  drawdownPct: number; // 0..1
  benchmark: number; // indexed to initial capital
  exposure: number; // 0..1 fraction of equity in market
}

export interface BacktestMetrics {
  totalReturnPct: number;
  cagrPct: number;
  maxDrawdownPct: number;
  volatilityAnnPct: number;
  sharpe: number;
  sortino: number;
  winRatePct: number;
  profitFactor: number;
  totalTrades: number;
  turnoverX: number;
  exposurePct: number;
  avgHoldingDays: number;
  bestMonthPct: number;
  worstMonthPct: number;
  benchmarkCagrPct: number;
  benchmarkMaxDdPct: number;
  alphaPct: number;
  totalCharges: number;
  finalEquity: number;
  /** Extra trade statistics (added later; may be missing in older saved runs). */
  expectancy?: number;
  avgWin?: number;
  avgLoss?: number;
  payoffRatio?: number;
  maxConsecutiveLosses?: number;
  calmar?: number;
}

export interface MonthlyReturn {
  year: number;
  month: number; // 1..12
  returnPct: number;
}

export interface SplitMetrics {
  train: BacktestMetrics;
  test: BacktestMetrics;
  trainBars: number;
  testBars: number;
  trainFrom: string;
  trainTo: string;
  testFrom: string;
  testTo: string;
}

export interface WalkForwardWindow {
  trainFrom: string;
  trainTo: string;
  testFrom: string;
  testTo: string;
  testCagrPct: number;
  testSharpe: number;
  testMaxDdPct: number;
  trades: number;
}

export interface SensitivityCell {
  a: number; // param A value
  b: number; // param B value
  cagrPct: number;
  sharpe: number;
  trades: number;
}

export interface BacktestResult {
  strategyId: string;
  symbol: string;
  label: string;
  params: Record<string, number>;
  config: FeeConfig;
  /** Present only for saved no-code custom strategies. */
  rules?: import("./custom").CustomRules;
  metrics: BacktestMetrics;
  equityCurve: EquityPoint[];
  trades: Trade[];
  monthlyReturns: MonthlyReturn[];
  split: SplitMetrics | null;
  walkForward: WalkForwardWindow[];
  sensitivity: { paramA: string; paramB: string; cells: SensitivityCell[] } | null;
  warnings: string[];
  dataInfo: {
    from: string;
    to: string;
    bars: number;
    missingBars: number;
    source: string;
    asOf: string;
  };
  generatedAt: string;
}
