import { describe, expect, it } from "vitest";
import { computeCharges } from "@/lib/engine/charges";
import { DEFAULT_FEE_CONFIG, type Candle, type FeeConfig } from "@/lib/engine/types";
import { STRATEGIES, getStrategy, defaultParams } from "@/lib/engine/strategies";
import { computeMetrics, computeMonthlyReturns } from "@/lib/engine/metrics";
import { runBacktest } from "@/lib/engine/backtest";
import { alignBenchmarkToSymbol } from "@/lib/engine/benchmark";
import { buildCustomStrategy, type CustomRules } from "@/lib/engine/custom";
import { assertTransition, isTerminal, canCancel, IllegalTransitionError } from "@/lib/orders/state-machine";
import { generateDemoCandles, DEMO_INSTRUMENTS } from "@/lib/market/demo-data";
import { countMissingTradingDays } from "@/lib/market/data";

const cfg = (over: Partial<FeeConfig> = {}): FeeConfig => ({
  ...DEFAULT_FEE_CONFIG,
  ...over,
});

describe("Indian charges model", () => {
  it("charges brokerage + STT + exchange + SEBI + GST + stamp duty on a delivery buy", () => {
    const c = computeCharges(1000, 10, "BUY", cfg());
    const value = 10000;
    const brokerage = Math.min(20, value * 0.0003); // ₹3 (pct < flat)
    expect(c.brokerage).toBeCloseTo(brokerage);
    expect(c.stt).toBeCloseTo(value * 0.001);
    expect(c.exchangeFee).toBeCloseTo(value * 0.0000297);
    expect(c.sebiFee).toBeCloseTo(value * 0.000001);
    expect(c.gst).toBeCloseTo((brokerage + c.exchangeFee + c.sebiFee) * 0.18);
    expect(c.stampDuty).toBeCloseTo(value * 0.00015);
    expect(c.total).toBeCloseTo(c.brokerage + c.stt + c.exchangeFee + c.sebiFee + c.gst + c.stampDuty);
  });

  it("sell side has no stamp duty and intraday STT is sell-only 0.025%", () => {
    const sell = computeCharges(100, 100, "SELL", cfg());
    expect(sell.stampDuty).toBe(0);
    const intradayBuy = computeCharges(100, 100, "BUY", cfg({ product: "INTRADAY" }));
    expect(intradayBuy.stt).toBeCloseTo(0);
    const intradaySell = computeCharges(100, 100, "SELL", cfg({ product: "INTRADAY" }));
    expect(intradaySell.stt).toBeCloseTo(10000 * 0.00025);
  });
});

describe("strategies registry", () => {
  it("exposes exactly the five transparent strategies with all metadata", () => {
    expect(STRATEGIES.map((s) => s.id)).toEqual([
      "sma_crossover",
      "rsi_mean_reversion",
      "donchian_breakout",
      "momentum_rotation",
      "bollinger_reversion",
    ]);
    for (const s of STRATEGIES) {
      expect(s.plainEnglish.length).toBeGreaterThan(50);
      expect(s.howItWorks.length).toBeGreaterThan(0);
      expect(s.risks.length).toBeGreaterThan(0);
      expect(s.params.length).toBeGreaterThan(0);
    }
  });

  it("every strategy returns signals with plain-English reasons", () => {
    const candles = generateDemoCandles(DEMO_INSTRUMENTS.find((i) => i.symbol === "RELIANCE")!);
    for (const s of STRATEGIES) {
      const sigs = s.signals(candles, defaultParams(s));
      expect(sigs.length).toBeGreaterThan(0);
      expect(sigs[0].reason.length).toBeGreaterThan(20);
    }
  });
});

describe("backtester — no look-ahead", () => {
  const base = generateDemoCandles(DEMO_INSTRUMENTS.find((i) => i.symbol === "TCS")!);
  const strat = getStrategy("sma_crossover")!;

  it("signals for bar i never change when future bars are mutated", () => {
    const params = defaultParams(strat);
    const cut = 500;
    const a = base.map((c) => ({ ...c }));
    const b = base.map((c) => ({ ...c }));
    // violently mutate everything AFTER the cut
    for (let i = cut + 1; i < b.length; i++) {
      b[i].close *= 3;
      b[i].open *= 3;
      b[i].high *= 3;
      b[i].low *= 3;
    }
    const sa = strat.signals(a, params).filter((s) => s.index <= cut);
    const sb = strat.signals(b, params).filter((s) => s.index <= cut);
    expect(sb).toEqual(sa);
  });

  it("fills always occur at the bar AFTER the signal (execution lag >= 1)", () => {
    const result = runBacktest({
      strategyId: strat.id,
      symbol: "TCS",
      label: "test",
      candles: base,
      params: defaultParams(strat),
      config: cfg({ sensitivity: { enabled: false, steps: 3 } }),
      dataInfo: { source: "DEMO_SIMULATED", missingBars: 0 },
    });
    const byIndex = new Map(
      strat.signals(base, defaultParams(strat)).map((s) => [s.index, s])
    );
    for (const t of result.trades) {
      const entryCandle = base.find((c) => c.ts === t.entryTs)!;
      const sigTs = base.find((c) => c.ts === t.entryTs)!.ts;
      void sigTs;
      // entry must be a candle whose PREVIOUS candle emitted the signal
      const idx = base.findIndex((c) => c.ts === entryCandle.ts);
      expect(byIndex.has(idx - 1)).toBe(true);
    }
    expect(result.trades.length).toBeGreaterThan(0);
  });
});

describe("custom strategy builder", () => {
  const base = generateDemoCandles(DEMO_INSTRUMENTS.find((i) => i.symbol === "RELIANCE")!);
  const rules: CustomRules = {
    entry: [{ left: { kind: "PRICE" }, op: "CROSSES_ABOVE", right: { kind: "SMA", period: 20 } }],
    exit: [{ left: { kind: "PRICE" }, op: "CROSSES_BELOW", right: { kind: "SMA", period: 20 } }],
    stopLossPct: 5,
    targetPct: 15,
    trailingStopPct: 0,
    maxHoldingDays: 0,
  };

  it("signals for bar i never change when future bars are mutated", () => {
    const def = buildCustomStrategy(rules);
    const cut = 500;
    const a = base.map((c) => ({ ...c }));
    const b = base.map((c) => ({ ...c }));
    for (let i = cut + 1; i < b.length; i++) {
      b[i].close *= 3;
      b[i].open *= 3;
      b[i].high *= 3;
      b[i].low *= 3;
    }
    expect(def.signals(b, {}).filter((s) => s.index <= cut)).toEqual(def.signals(a, {}).filter((s) => s.index <= cut));
  });

  it("runs through the backtester with risk exits, extra metrics and stored rules", () => {
    const result = runBacktest({
      strategyId: "custom",
      symbol: "RELIANCE",
      label: "custom test",
      candles: base,
      params: {},
      config: cfg({ sensitivity: { enabled: false, steps: 3 } }),
      customRules: rules,
      dataInfo: { source: "DEMO_SIMULATED", missingBars: 0 },
    });
    expect(result.strategyId).toBe("custom");
    expect(result.rules).toEqual(rules);
    expect(result.sensitivity).toBeNull();
    expect(result.trades.length).toBeGreaterThan(0);
    expect(result.metrics.expectancy).toBeDefined();
    expect(result.metrics.maxConsecutiveLosses).toBeGreaterThanOrEqual(0);
    expect(result.trades.some((t) => /Stop-loss|Target|Exit rule matched/.test(t.exitReason))).toBe(true);
  });

  it("max holding days forces exits and only uses the configured operands", () => {
    const def = buildCustomStrategy({
      entry: [{ left: { kind: "RSI", period: 14 }, op: "LESS_THAN", right: { kind: "CONST", value: 35 } }],
      exit: [],
      stopLossPct: 0,
      targetPct: 0,
      trailingStopPct: 0,
      maxHoldingDays: 5,
    });
    const sigs = def.signals(base, {});
    expect(sigs.length).toBeGreaterThan(0);
    expect(sigs.some((s) => s.side === "SELL" && s.reason.includes("Max holding period"))).toBe(true);
  });
});

describe("backtester — behaviour and metrics", () => {
  const base = generateDemoCandles(DEMO_INSTRUMENTS.find((i) => i.symbol === "RELIANCE")!);
  const strat = getStrategy("bollinger_reversion")!;

  it("produces sane metrics on a full run", () => {
    const result = runBacktest({
      strategyId: strat.id,
      symbol: "RELIANCE",
      label: "test",
      candles: base,
      params: defaultParams(strat),
      config: cfg({ walkForward: { enabled: true, windows: 3 } }),
      dataInfo: { source: "DEMO_SIMULATED", missingBars: 0 },
    });
    const m = result.metrics;
    expect(m.totalTrades).toBeGreaterThan(0);
    expect(m.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    expect(m.maxDrawdownPct).toBeLessThanOrEqual(100);
    expect(m.exposurePct).toBeGreaterThanOrEqual(0);
    expect(m.exposurePct).toBeLessThanOrEqual(100);
    expect(m.volatilityAnnPct).toBeGreaterThan(0);
    expect(result.split).not.toBeNull();
    expect(result.walkForward.length).toBe(3);
    expect(result.warnings.some((w) => w.includes("SIMULATED"))).toBe(true);
    // equity curve length matches candle count
    expect(result.equityCurve.length).toBe(base.length);
    // total charges are positive when trades happened
    expect(m.totalCharges).toBeGreaterThan(0);
  });

  it("charges reduce equity vs a zero-fee run", () => {
    const withFees = runBacktest({
      strategyId: strat.id, symbol: "RELIANCE", label: "x", candles: base,
      params: defaultParams(strat), config: cfg(), dataInfo: { source: "X", missingBars: 0 },
    });
    const zeroFees = runBacktest({
      strategyId: strat.id, symbol: "RELIANCE", label: "x", candles: base,
      params: defaultParams(strat),
      config: cfg({
        slippagePct: 0,
        brokerage: { flatPerOrder: 0, pctPerOrder: 0 },
        stt: { deliveryBuy: 0, deliverySell: 0, intradaySell: 0 },
        exchangeFeePct: 0, sebiFeePerCrore: 0, gstPct: 0, stampDutyPct: 0,
      }),
      dataInfo: { source: "X", missingBars: 0 },
    });
    expect(zeroFees.metrics.totalCharges).toBe(0);
    expect(zeroFees.metrics.totalCharges).toBeLessThan(withFees.metrics.totalCharges);
    expect(zeroFees.metrics.finalEquity).toBeGreaterThan(withFees.metrics.finalEquity);
  });

  it("rejects short datasets", () => {
    expect(() =>
      runBacktest({
        strategyId: strat.id, symbol: "X", label: "x",
        candles: base.slice(0, 50), params: {}, config: cfg(),
        dataInfo: { source: "X", missingBars: 0 },
      })
    ).toThrow(/at least 60/);
  });
});

describe("metrics", () => {
  it("drawdown, win rate and monthly returns computed correctly on a synthetic curve", () => {
    const curve = [
      { ts: "2024-01-01", equity: 100, drawdownPct: 0, benchmark: 100, exposure: 0 },
      { ts: "2024-01-02", equity: 110, drawdownPct: 0, benchmark: 100, exposure: 1 },
      { ts: "2024-02-01", equity: 88, drawdownPct: 0.2, benchmark: 100, exposure: 1 },
      { ts: "2024-02-02", equity: 90, drawdownPct: 0.1818, benchmark: 100, exposure: 0 },
    ];
    const trades = [
      { netPnl: 10, grossPnl: 11, charges: 1 } as never,
      { netPnl: -8, grossPnl: -7, charges: 1 } as never,
    ];
    const m = computeMetrics(curve, trades, 100, 0, curve);
    expect(m.maxDrawdownPct).toBeCloseTo(20);
    expect(m.winRatePct).toBeCloseTo(50);
    expect(m.exposurePct).toBeCloseTo(50);
    expect(m.totalReturnPct).toBeCloseTo(-10);
  });

  it("benchmark max drawdown comes from the benchmark series, not the strategy curve", () => {
    const curve = [
      { ts: "2024-01-01", equity: 100, drawdownPct: 0, benchmark: 100, exposure: 0 },
      { ts: "2024-01-02", equity: 100, drawdownPct: 0, benchmark: 80, exposure: 0 },
      { ts: "2024-01-03", equity: 100, drawdownPct: 0, benchmark: 50, exposure: 0 },
      { ts: "2024-01-04", equity: 100, drawdownPct: 0, benchmark: 60, exposure: 0 },
    ];
    const m = computeMetrics(curve, [], 100, 0, curve);
    expect(m.maxDrawdownPct).toBeCloseTo(0);
    expect(m.benchmarkMaxDdPct).toBeCloseTo(50);
  });

  it("monthly returns include the final month and chain from the prior month close", () => {
    const curve = [
      { ts: "2024-01-02", equity: 100, drawdownPct: 0, benchmark: 100, exposure: 0 },
      { ts: "2024-01-31", equity: 110, drawdownPct: 0, benchmark: 100, exposure: 0 },
      { ts: "2024-02-01", equity: 110, drawdownPct: 0, benchmark: 100, exposure: 0 },
      { ts: "2024-02-29", equity: 121, drawdownPct: 0, benchmark: 100, exposure: 0 },
    ];
    expect(computeMonthlyReturns(curve)).toEqual([
      { year: 2024, month: 1, returnPct: expect.closeTo(10) },
      { year: 2024, month: 2, returnPct: expect.closeTo(10) },
    ]);
  });
});

describe("executor honours signal side", () => {
  it("never opens a long from a SELL signal when the first entry was unaffordable", () => {
    const path: Candle[] = [];
    const start = Date.UTC(2020, 0, 1);
    for (let i = 0; i < 400; i++) {
      let c = 10000;
      if (i >= 120 && i < 150) c = 10000 + (600 * (i - 120)) / 30;
      else if (i >= 150 && i < 220) c = 10600 - (1200 * (i - 150)) / 70;
      else if (i >= 220 && i < 300) c = 9400 + (1400 * (i - 220)) / 80;
      else if (i >= 300) c = 10800;
      path.push({
        ts: new Date(start + i * 86400000).toISOString().slice(0, 10),
        open: c,
        high: c * 1.001,
        low: c * 0.999,
        close: c,
        volume: 1e6,
      });
    }
    const result = runBacktest({
      strategyId: "custom",
      symbol: "TEST",
      label: "side test",
      candles: path,
      params: {},
      config: cfg({ initialCapital: 10000, sensitivity: { enabled: false, steps: 3 } }),
      customRules: {
        entry: [{ left: { kind: "PRICE" }, op: "CROSSES_ABOVE", right: { kind: "CONST", value: 10500 } }],
        exit: [{ left: { kind: "PRICE" }, op: "CROSSES_BELOW", right: { kind: "CONST", value: 9500 } }],
        stopLossPct: 0,
        targetPct: 0,
        trailingStopPct: 0,
        maxHoldingDays: 0,
      },
      dataInfo: { source: "SYNTHETIC", missingBars: 0 },
    });
    // ₹10,000 capital can never afford one share above ₹10,500, so no trade
    // should exist. The executor used to invert this: the first BUY was
    // skipped, then the SELL "exit" opened a long.
    expect(result.trades).toHaveLength(0);
  });
});

describe("data gap detector", () => {
  it("allows per-year NSE holidays instead of one allowance per series", () => {
    // 5-year span with ~68 weekday holidays removed — clean real-market data.
    const days: Candle[] = [];
    const start = Date.UTC(2021, 11, 20);
    let weekdayIndex = 0;
    for (let i = 0; i < 1826; i++) {
      const d = new Date(start + i * 86400000);
      const dow = d.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      weekdayIndex++;
      if (weekdayIndex % 19 === 0) continue; // ~68 "holidays"
      days.push({ ts: d.toISOString().slice(0, 10), open: 1, high: 1, low: 1, close: 1, volume: 1 });
    }
    expect(countMissingTradingDays(days)).toBe(0);
  });

  it("still flags genuine gaps", () => {
    const days: Candle[] = [];
    const start = Date.UTC(2025, 0, 1);
    for (let i = 0; i < 365; i++) {
      const d = new Date(start + i * 86400000);
      const dow = d.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      if (i > 100 && i < 210) continue; // a real ~110-day data hole
      days.push({ ts: d.toISOString().slice(0, 10), open: 1, high: 1, low: 1, close: 1, volume: 1 });
    }
    expect(countMissingTradingDays(days)).toBeGreaterThan(30);
  });
});

describe("order state machine", () => {
  it("allows the documented happy path", () => {
    expect(() => assertTransition("PENDING_SUBMIT", "SUBMITTED")).not.toThrow();
    expect(() => assertTransition("SUBMITTED", "ACCEPTED")).not.toThrow();
    expect(() => assertTransition("ACCEPTED", "FILLED")).not.toThrow();
    expect(() => assertTransition("ACCEPTED", "CANCELLED")).not.toThrow();
    expect(() => assertTransition("ACCEPTED", "REJECTED")).not.toThrow();
  });

  it("blocks illegal transitions and mutating terminal states", () => {
    expect(() => assertTransition("FILLED", "CANCELLED")).toThrow(IllegalTransitionError);
    expect(() => assertTransition("REJECTED", "SUBMITTED")).toThrow(IllegalTransitionError);
    expect(() => assertTransition("PENDING_SUBMIT", "FILLED")).toThrow(IllegalTransitionError);
    expect(() => assertTransition("CANCELLED", "CANCELLED")).toThrow(IllegalTransitionError);
    expect(isTerminal("FAILED")).toBe(true);
    expect(isTerminal("SUBMITTED")).toBe(false);
    expect(canCancel("ACCEPTED")).toBe(true);
    expect(canCancel("FILLED")).toBe(false);
  });
});

// A symbol whose 50/200-day averages cross several times.
const infy = generateDemoCandles(DEMO_INSTRUMENTS.find((i) => i.symbol === "INFY")!);
const smaDef = getStrategy("sma_crossover")!;

describe("out-of-sample windows", () => {
  const run = (over: Partial<Parameters<typeof runBacktest>[0]> = {}) =>
    runBacktest({
      strategyId: smaDef.id, symbol: "INFY", label: "x", candles: infy, params: defaultParams(smaDef),
      config: cfg({ walkForward: { enabled: true, windows: 3 } }), dataInfo: { source: "X", missingBars: 0 }, ...over,
    });

  it("trade a 50/200 crossover, although no window is 200 bars long", () => {
    const r = run();
    const inWindow = (w: (typeof r.walkForward)[number]) =>
      r.trades.filter((t) => t.exitTs >= w.testFrom && t.exitTs <= w.testTo).length;
    expect(r.walkForward.map((w) => w.trades)).toEqual(r.walkForward.map(inWindow));
    expect(r.walkForward.some((w) => w.testCagrPct !== 0)).toBe(true);
    expect(r.split!.train.totalTrades + r.split!.test.totalTrades).toBe(r.trades.length);
  });

  it("chain up to the full result, so nothing is lost or counted twice", () => {
    const r = run();
    const full = 1 + r.metrics.totalReturnPct / 100;
    const parts = (1 + r.split!.train.totalReturnPct / 100) * (1 + r.split!.test.totalReturnPct / 100);
    expect(parts).toBeCloseTo(full, 10);
    const bench = (m: { benchmarkCagrPct: number }, bars: number) => (1 + m.benchmarkCagrPct / 100) ** (bars / 252);
    // The test window's benchmark starts from its own first day.
    const testBars = infy.slice(-r.split!.testBars);
    expect(bench(r.split!.test, testBars.length)).toBeCloseTo(testBars.at(-1)!.close / testBars[0].close, 6);
  });

  it("do not change when later data changes", () => {
    const first = run().walkForward[0];
    const cut = infy.findIndex((c) => c.ts === first.testTo) + 1;
    const changed = infy.map((c, i) => (i < cut ? c : { ...c, open: c.open * 3, high: c.high * 3, low: c.low * 3, close: c.close * 3 }));
    expect(run({ candles: changed }).walkForward[0]).toEqual(first);
  });

  it("use the benchmark for relative momentum", () => {
    const args = { strategyId: "momentum_rotation", params: { lookback: 20, bufferPct: 1 } };
    const flat = infy.map((c) => ({ ...c, close: 100 }));
    const rising = infy.map((c, i) => ({ ...c, close: 100 * 1.01 ** i }));
    expect(run({ ...args, benchmarkCandles: flat }).walkForward).not.toEqual(run({ ...args, benchmarkCandles: rising }).walkForward);
  });

  it("say so when the strategy was never invested, instead of calling it unprofitable", () => {
    const quiet = infy.map((c) => ({ ...c, open: 100, high: 100, low: 100, close: 100 }));
    const warnings = run({ candles: quiet }).warnings.filter((w) => w.startsWith("Walk-forward"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/held no position/);
  });
});

describe("costs", () => {
  it("caps brokerage at the flat amount for orders of any size", () => {
    const brokerage = (value: number) => computeCharges(value, 1, "BUY", cfg()).brokerage;
    expect(brokerage(10_000)).toBeCloseTo(3);
    expect([200_000, 200_001, 1_000_000].map(brokerage)).toEqual([20, 20, 20]);
  });

  it("still trades when the whole balance is used, and never overspends", () => {
    const at = (positionSizePct: number) =>
      runBacktest({
        strategyId: smaDef.id, symbol: "INFY", label: "x", candles: infy, params: defaultParams(smaDef),
        config: cfg({ positionSizePct }), dataInfo: { source: "X", missingBars: 0 },
      });
    const all = at(100);
    expect(all.trades.length).toBeGreaterThan(0);
    expect(all.trades.length).toBe(at(95).trades.length);
    // Exposure above 100% would mean that cash went negative.
    expect(Math.max(...all.equityCurve.map((p) => p.exposure))).toBeLessThanOrEqual(1);
  });
});

describe("benchmark alignment", () => {
  it("matches by date and carries the last known value over gaps", () => {
    const c = (ts: string, close: number) => ({ ts, open: close, high: close, low: close, close, volume: 1 });
    const symbol = [c("2026-01-05", 1), c("2026-01-06", 1), c("2026-01-07", 1)];
    const benchmark = [c("2026-01-07", 30), c("2026-01-02", 10), c("2026-01-05", 20)];
    expect(alignBenchmarkToSymbol(symbol, benchmark).map((b) => [b.ts, b.close])).toEqual([
      ["2026-01-05", 20],
      ["2026-01-06", 20],
      ["2026-01-07", 30],
    ]);
    expect(alignBenchmarkToSymbol(symbol, [])).toEqual([]);
  });
});

describe("sortino", () => {
  it("averages downside over all days, not only the losing ones", () => {
    // +1% on nine days and -1% on the tenth, with no risk-free rate.
    let equity = 100;
    const curve = [equity, ...Array.from({ length: 10 }, (_, i) => (equity *= i === 9 ? 0.99 : 1.01))].map((e, i) => ({
      ts: `2026-01-${String(i + 1).padStart(2, "0")}`, equity: e, drawdownPct: 0, benchmark: 100, exposure: 1,
    }));
    const mean = (9 * 0.01 - 0.01) / 10;
    const downside = Math.sqrt(0.01 ** 2 / 10);
    expect(computeMetrics(curve, [], 100, 0, curve).sortino).toBeCloseTo((mean / downside) * Math.sqrt(252), 6);
  });
});
