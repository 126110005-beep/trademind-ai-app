import { describe, expect, it } from "vitest";
import { orderStatusFilterSchema, symbolParamSchema, watchlistItemAddSchema } from "@/lib/validation";

describe("order status query validation", () => {
  it("accepts known order statuses", () => {
    expect(orderStatusFilterSchema.parse("FILLED")).toBe("FILLED");
  });

  it("rejects unknown order statuses", () => {
    expect(orderStatusFilterSchema.safeParse("NOT_A_STATUS").success).toBe(false);
  });

  it("accepts NSE symbols with & or . and normalises case", () => {
    expect(symbolParamSchema.parse(" m&m ")).toBe("M&M");
    expect(symbolParamSchema.parse("bajaj-auto")).toBe("BAJAJ-AUTO");
    expect(symbolParamSchema.safeParse("bad symbol").success).toBe(false);
  });

  it("validates and uppercases watchlist item symbols", () => {
    expect(watchlistItemAddSchema.parse({ symbol: "infy" })).toEqual({ symbol: "INFY" });
    expect(watchlistItemAddSchema.safeParse({ symbol: "" }).success).toBe(false);
  });
});
