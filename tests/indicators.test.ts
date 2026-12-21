import { describe, expect, it } from "vitest";
import { sma, ema, rsi, bollinger, donchian, macd, momentum, atr, rollingVwap } from "@/lib/engine/indicators";

describe("indicators", () => {
  it("sma matches manual average once window fills", () => {
    const v = [1, 2, 3, 4, 5, 6];
    const out = sma(v, 3);
    expect(Number.isNaN(out[0])).toBe(true);
    expect(Number.isNaN(out[1])).toBe(true);
    expect(out[2]).toBeCloseTo(2);
    expect(out[5]).toBeCloseTo(5);
  });

  it("ema seeds with sma and converges", () => {
    const v = Array.from({ length: 50 }, (_, i) => 100 + i);
    const out = ema(v, 10);
    expect(out[9]).toBeCloseTo(104.5);
    expect(out[49]).toBeGreaterThan(out[9]);
  });

  it("rsi is bounded 0..100 and hits extremes on monotonic series", () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up, 14)[14]).toBe(100);
    const down = Array.from({ length: 30 }, (_, i) => 100 - i);
    expect(rsi(down, 14)[14]).toBe(0);
    const mixed = [10, 11, 9, 12, 8, 13, 7, 12, 9, 14, 8, 13, 9, 15, 10, 12, 11, 14, 10, 13];
    for (const v of rsi(mixed, 14)) {
      if (!Number.isNaN(v)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });

  it("bollinger bands enclose the mid band", () => {
    const v = [10, 12, 11, 13, 12, 14, 13, 15, 14, 16, 15, 17, 16, 18, 17, 19, 18, 20, 19, 21];
    const b = bollinger(v, 10, 2);
    for (let i = 10; i < v.length; i++) {
      expect(b.upper[i]).toBeGreaterThan(b.mid[i]);
      expect(b.lower[i]).toBeLessThan(b.mid[i]);
    }
  });

  it("donchian excludes the current bar (no look-ahead in channel)", () => {
    const candles = Array.from({ length: 25 }, (_, i) => ({
      ts: `2024-01-${String(i + 1).padStart(2, "0")}`,
      open: 100, high: 100 + i, low: 100 - i, close: 100, volume: 1000,
    }));
    const d = donchian(candles, 10);
    // window at index 20 = bars 10..19 → high 119, low 81
    expect(d.upper[20]).toBeCloseTo(119);
    expect(d.lower[20]).toBeCloseTo(81);
    expect(Number.isNaN(d.upper[9])).toBe(true);
  });

  it("macd produces signal after enough bars", () => {
    const v = Array.from({ length: 100 }, (_, i) => 50 + Math.sin(i / 5) * 10 + i * 0.1);
    const m = macd(v);
    expect(Number.isNaN(m.macd[10])).toBe(true);
    expect(Number.isNaN(m.macd[30])).toBe(false);
    expect(Number.isNaN(m.hist[45])).toBe(false);
  });

  it("atr is NaN-padded then reports positive ranges", () => {
    const candles = Array.from({ length: 20 }, (_, i) => ({
      ts: `2024-01-${String(i + 1).padStart(2, "0")}`,
      open: 100, high: 105 + i, low: 95 - i, close: 100, volume: 1000,
    }));
    const out = atr(candles, 14);
    expect(Number.isNaN(out[13])).toBe(true);
    expect(out[14]).toBeGreaterThan(0);
    expect(Number.isNaN(out[19])).toBe(false);
  });

  it("rolling vwap stays inside the price range and needs a full window", () => {
    const candles = Array.from({ length: 10 }, (_, i) => ({
      ts: `2024-01-${String(i + 1).padStart(2, "0")}`,
      open: 100 + i, high: 102 + i, low: 98 + i, close: 100 + i, volume: 100 + i * 10,
    }));
    const out = rollingVwap(candles, 5);
    expect(Number.isNaN(out[3])).toBe(true);
    for (let i = 4; i < 10; i++) {
      expect(out[i]).toBeGreaterThanOrEqual(candles[i - 4].low);
      expect(out[i]).toBeLessThanOrEqual(candles[i].high);
    }
  });

  it("momentum is a simple trailing return", () => {
    const out = momentum([100, 110, 121, 100], 2);
    expect(out[2]).toBeCloseTo(0.21);
    expect(out[3]).toBeCloseTo(100 / 110 - 1);
  });
});
