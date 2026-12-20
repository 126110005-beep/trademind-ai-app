import { bollinger, donchian, momentum, rsi, sma } from "./indicators";
import type { Candle, RawSignal, StrategyDef } from "./types";

/**
 * The five transparent strategies. Every signal carries a plain-English
 * `reason` string so the UI can answer "why did it trade?" for each entry
 * and exit.
 *
 * IMPORTANT: signals() only inspects data at index i or EARLIER. The
 * backtester executes at the open of i+1. A dedicated test mutates future
 * bars and asserts that past signals are unchanged (no look-ahead).
 */

export const smaCrossover: StrategyDef = {
  id: "sma_crossover",
  name: "SMA Crossover",
  tagline: "Ride medium-term trends; exit when they fade.",
  plainEnglish:
    "Buys when a short-term average price crosses above a long-term average price (a sign of rising momentum) and exits when it crosses back below. All-or-nothing: either you are fully invested or fully in cash.",
  howItWorks: [
    "Compute a fast simple moving average (SMA) and a slow SMA of daily closes.",
    "When the fast SMA rises above the slow SMA (golden cross), enter the next trading day's open.",
    "When the fast SMA falls below the slow SMA (death cross), exit at the next trading day's open.",
    "Only daily closing data up to each bar is used; orders execute one bar later.",
  ],
  risks: [
    "Whipsaw losses in sideways markets: repeated small losses around crossovers.",
    "Late entries/exits by design — the trend must be established before acting.",
    "No position sizing by volatility; full-size entry each time.",
  ],
  params: [
    { key: "fastPeriod", label: "Fast SMA period", min: 5, max: 100, step: 1, default: 50, help: "Short moving average window (days)" },
    { key: "slowPeriod", label: "Slow SMA period", min: 20, max: 250, step: 5, default: 200, help: "Long moving average window (days)" },
  ],
  sensitivityParams: ["fastPeriod", "slowPeriod"],
  signals(candles, params) {
    const fast = sma(candles.map((c) => c.close), Math.round(params.fastPeriod));
    const slow = sma(candles.map((c) => c.close), Math.round(params.slowPeriod));
    const signals: RawSignal[] = [];
    let inPosition = false;
    for (let i = 1; i < candles.length; i++) {
      if (Number.isNaN(fast[i]) || Number.isNaN(slow[i]) || Number.isNaN(fast[i - 1]) || Number.isNaN(slow[i - 1])) continue;
      const crossedUp = fast[i - 1] <= slow[i - 1] && fast[i] > slow[i];
      const crossedDown = fast[i - 1] >= slow[i - 1] && fast[i] < slow[i];
      if (!inPosition && crossedUp) {
        inPosition = true;
        signals.push({
          index: i,
          side: "BUY",
          reason: `Fast SMA(${params.fastPeriod}) rose above slow SMA(${params.slowPeriod}) — trend turned up`,
          values: { fast: fast[i], slow: slow[i] },
        });
      } else if (inPosition && crossedDown) {
        inPosition = false;
        signals.push({
          index: i,
          side: "SELL",
          reason: `Fast SMA(${params.fastPeriod}) fell below slow SMA(${params.slowPeriod}) — trend turned down`,
          values: { fast: fast[i], slow: slow[i] },
        });
      }
    }
    return signals;
  },
};

export const rsiMeanReversion: StrategyDef = {
  id: "rsi_mean_reversion",
  name: "RSI Mean Reversion",
  tagline: "Buy washed-out rallies, sell when they recover.",
  plainEnglish:
    "Buys when the RSI drops below the oversold level (price has fallen unusually hard) and exits when RSI recovers above the overbought level. Contrarian: it assumes sharp short-term falls tend to bounce.",
  howItWorks: [
    "Compute RSI (Wilder's) over the chosen period on daily closes.",
    "When RSI crosses below the oversold threshold, enter at the next day's open.",
    "When RSI rises above the overbought threshold, exit at the next day's open.",
    "One position at a time; long-only.",
  ],
  risks: [
    "Falling-knife risk: RSI can stay oversold while price keeps falling.",
    "Works poorly in sustained downtrends.",
    "Few trades in strong trending markets — long cash periods.",
  ],
  params: [
    { key: "period", label: "RSI period", min: 5, max: 40, step: 1, default: 14, help: "RSI lookback (days)" },
    { key: "oversold", label: "Oversold level", min: 10, max: 40, step: 1, default: 30, help: "Enter below this RSI" },
    { key: "overbought", label: "Overbought level", min: 60, max: 90, step: 1, default: 60, help: "Exit above this RSI" },
  ],
  sensitivityParams: ["oversold", "overbought"],
  signals(candles, params) {
    const r = rsi(candles.map((c) => c.close), Math.round(params.period));
    const signals: RawSignal[] = [];
    let inPosition = false;
    for (let i = 1; i < candles.length; i++) {
      if (Number.isNaN(r[i]) || Number.isNaN(r[i - 1])) continue;
      if (!inPosition && r[i - 1] >= params.oversold && r[i] < params.oversold) {
        inPosition = true;
        signals.push({
          index: i,
          side: "BUY",
          reason: `RSI(${params.period}) crossed below ${params.oversold} (was ${r[i - 1].toFixed(1)}, now ${r[i].toFixed(1)}) — oversold bounce attempt`,
          values: { rsi: r[i] },
        });
      } else if (inPosition && r[i - 1] <= params.overbought && r[i] > params.overbought) {
        inPosition = false;
        signals.push({
          index: i,
          side: "SELL",
          reason: `RSI(${params.period}) crossed above ${params.overbought} (was ${r[i - 1].toFixed(1)}, now ${r[i].toFixed(1)}) — recovery target reached`,
          values: { rsi: r[i] },
        });
      }
    }
    return signals;
  },
};

export const donchianBreakout: StrategyDef = {
  id: "donchian_breakout",
  name: "Donchian Breakout",
  tagline: "Buy new highs, cut at new lows.",
  plainEnglish:
    "Buys when price closes above the highest high of the last N days (a breakout) and exits when price closes below the lowest low of the last M days. The classic turtle-trading idea.",
  howItWorks: [
    "Track the highest high of the PRIOR N days (entry channel) and lowest low of the prior M days (exit channel).",
    "When a day's close exceeds the entry channel, buy at the next day's open.",
    "When a day's close falls below the exit channel, sell at the next day's open.",
    "Channels exclude the current bar, so breakouts are always confirmed on prior data only.",
  ],
  risks: [
    "False breakouts are common; stop-and-re-enter churn can be costly.",
    "Trend-following gives back a large part of open profits at reversals.",
    "Long flat periods between breakouts.",
  ],
  params: [
    { key: "entryLookback", label: "Entry lookback (days)", min: 10, max: 120, step: 5, default: 20, help: "Buy when close exceeds this many days' high" },
    { key: "exitLookback", label: "Exit lookback (days)", min: 5, max: 60, step: 5, default: 10, help: "Sell when close falls below this many days' low" },
  ],
  sensitivityParams: ["entryLookback", "exitLookback"],
  signals(candles, params) {
    const entry = donchian(candles, Math.round(params.entryLookback));
    const exit = donchian(candles, Math.round(params.exitLookback));
    const signals: RawSignal[] = [];
    let inPosition = false;
    for (let i = 1; i < candles.length; i++) {
      if (Number.isNaN(entry.upper[i]) || Number.isNaN(exit.lower[i])) continue;
      const c = candles[i].close;
      if (!inPosition && c > entry.upper[i]) {
        inPosition = true;
        signals.push({
          index: i,
          side: "BUY",
          reason: `Close ₹${c.toFixed(2)} broke above the ${params.entryLookback}-day high of ₹${entry.upper[i].toFixed(2)} — upside breakout`,
          values: { channelHigh: entry.upper[i] },
        });
      } else if (inPosition && c < exit.lower[i]) {
        inPosition = false;
        signals.push({
          index: i,
          side: "SELL",
          reason: `Close ₹${c.toFixed(2)} broke below the ${params.exitLookback}-day low of ₹${exit.lower[i].toFixed(2)} — downside exit triggered`,
          values: { channelLow: exit.lower[i] },
        });
      }
    }
    return signals;
  },
};

export const momentumRotation: StrategyDef = {
  id: "momentum_rotation",
  name: "Momentum Rotation (vs NIFTY 50)",
  tagline: "Hold only while the stock outpaces the index.",
  plainEnglish:
    "Compares the stock's trailing N-day return with the NIFTY 50's over the same window. Buys when the stock's momentum beats the index and exits when it falls behind. A transparent single-stock version of rotation strategies.",
  howItWorks: [
    "Compute the stock's trailing N-day return and the benchmark's N-day return (both up to each bar).",
    "When stock momentum crosses above benchmark momentum, enter the next day.",
    "When it crosses below, exit the next day.",
    "Momentum is measured on closes only, never on same-bar information.",
  ],
  risks: [
    "High turnover when relative momentum flips frequently.",
    "Sector-concentration risk: the strongest stock may be a single hot sector.",
    "Momentum crashes: sharp reversals hit this approach hard.",
  ],
  params: [
    { key: "lookback", label: "Momentum lookback (days)", min: 20, max: 250, step: 10, default: 90, help: "Trailing return window" },
    { key: "bufferPct", label: "Exit buffer (%)", min: 0, max: 5, step: 0.5, default: 1, help: "Exit only if stock momentum trails benchmark by more than this" },
  ],
  sensitivityParams: ["lookback", "bufferPct"],
  signals(candles, params, benchmarkCandles?) {
    const closes = candles.map((c) => c.close);
    const stockMom = momentum(closes, Math.round(params.lookback));
    const benchMom = benchmarkCandles
      ? momentum(benchmarkCandles.map((c) => c.close), Math.round(params.lookback))
      : new Array(candles.length).fill(0);
    const signals: RawSignal[] = [];
    let inPosition = false;
    for (let i = 1; i < candles.length; i++) {
      if (Number.isNaN(stockMom[i])) continue;
      const bm = Number.isNaN(benchMom[i]) ? 0 : benchMom[i];
      const diff = stockMom[i] - bm;
      const prevDiff =
        Number.isNaN(stockMom[i - 1]) ? NaN : stockMom[i - 1] - (Number.isNaN(benchMom[i - 1]) ? 0 : benchMom[i - 1]);
      const buffer = params.bufferPct / 100;
      if (!inPosition && (Number.isNaN(prevDiff) ? diff > 0 : prevDiff <= 0 && diff > 0)) {
        inPosition = true;
        signals.push({
          index: i,
          side: "BUY",
          reason: `Stock ${params.lookback}-day return ${(diff * 100).toFixed(1)}pp above NIFTY 50 — relative momentum turned positive`,
          values: { stockMom: stockMom[i], benchMom: bm },
        });
      } else if (inPosition && prevDiff >= -buffer && diff < -buffer) {
        inPosition = false;
        signals.push({
          index: i,
          side: "SELL",
          reason: `Stock ${params.lookback}-day return ${(diff * 100).toFixed(1)}pp below NIFTY 50 (beyond ${params.bufferPct}% buffer) — relative momentum lost`,
          values: { stockMom: stockMom[i], benchMom: bm },
        });
      }
    }
    return signals;
  },
};

export const bollingerReversion: StrategyDef = {
  id: "bollinger_reversion",
  name: "Bollinger Reversion",
  tagline: "Buy statistical dips below the lower band.",
  plainEnglish:
    "Buys when price closes below the lower Bollinger Band (N-day average minus M standard deviations) and exits when price recovers to the middle band. Assumes stretched prices snap back toward the mean.",
  howItWorks: [
    "Compute the N-day SMA and standard deviation of daily closes.",
    "Lower band = SMA − M × stddev; middle band = SMA.",
    "Buy at next day's open when close falls under the lower band.",
    "Exit at next day's open when close recovers to or above the middle band.",
  ],
  risks: [
    "In strong downtrends, price can ride the lower band for weeks (band-walking).",
    "Mean reversion and trend-following rarely work together — this loses money in sustained trends.",
    "Volatility spikes widen bands and can trap positions.",
  ],
  params: [
    { key: "period", label: "Band period", min: 10, max: 100, step: 5, default: 20, help: "SMA window (days)" },
    { key: "stdDev", label: "Std deviations", min: 1, max: 4, step: 0.25, default: 2, help: "Band width multiplier" },
  ],
  sensitivityParams: ["period", "stdDev"],
  signals(candles, params) {
    const closes = candles.map((c) => c.close);
    const bands = bollinger(closes, Math.round(params.period), params.stdDev);
    const signals: RawSignal[] = [];
    let inPosition = false;
    for (let i = 1; i < candles.length; i++) {
      if (Number.isNaN(bands.lower[i]) || Number.isNaN(bands.mid[i])) continue;
      const c = candles[i].close;
      if (!inPosition && c < bands.lower[i] && candles[i - 1].close >= bands.lower[i - 1]) {
        inPosition = true;
        signals.push({
          index: i,
          side: "BUY",
          reason: `Close ₹${c.toFixed(2)} fell under the lower band (₹${bands.lower[i].toFixed(2)}, ${params.period}-day SMA ± ${params.stdDev}σ) — statistical dip`,
          values: { lower: bands.lower[i], mid: bands.mid[i], upper: bands.upper[i] },
        });
      } else if (inPosition && c >= bands.mid[i] && candles[i - 1].close < bands.mid[i - 1]) {
        inPosition = false;
        signals.push({
          index: i,
          side: "SELL",
          reason: `Close ₹${c.toFixed(2)} recovered to the middle band (₹${bands.mid[i].toFixed(2)}) — mean reached, exit`,
          values: { lower: bands.lower[i], mid: bands.mid[i], upper: bands.upper[i] },
        });
      }
    }
    return signals;
  },
};

export const STRATEGIES: StrategyDef[] = [
  smaCrossover,
  rsiMeanReversion,
  donchianBreakout,
  momentumRotation,
  bollingerReversion,
];

export function getStrategy(id: string): StrategyDef | undefined {
  return STRATEGIES.find((s) => s.id === id);
}

export function defaultParams(s: StrategyDef): Record<string, number> {
  return Object.fromEntries(s.params.map((p) => [p.key, p.default]));
}
