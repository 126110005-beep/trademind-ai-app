import { describe, expect, it } from "vitest";
import { calculatePositionSize } from "@/lib/risk/position-size";

describe("calculatePositionSize", () => {
  it("sizes down to the risk budget and reports stop exposure", () => {
    expect(calculatePositionSize(100_000, 1, 100, 95)).toEqual({
      ok: true,
      quantity: 200,
      riskBudget: 1_000,
      riskAtStop: 1_000,
      notional: 20_000,
      capitalLimited: false,
    });
  });

  it("caps quantity at the cash-only account value", () => {
    expect(calculatePositionSize(1_000, 1, 100, 99.99)).toEqual({
      ok: true,
      quantity: 10,
      riskBudget: 10,
      riskAtStop: expect.closeTo(0.1),
      notional: 1_000,
      capitalLimited: true,
    });
  });

  it("rejects invalid, non-long, and sub-share risk inputs", () => {
    expect(calculatePositionSize(100_000, 0, 100, 95).ok).toBe(false);
    expect(calculatePositionSize(100_000, 1, 100, 100).ok).toBe(false);
    expect(calculatePositionSize(100, 1, 100, 1).ok).toBe(false);
    expect(calculatePositionSize(Number.NaN, 1, 100, 95).ok).toBe(false);
  });
});
