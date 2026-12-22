import { describe, expect, it } from "vitest";
import { parseScreenerCsv, ScreenerCsvError } from "@/lib/screener/csv";
import { screenHistories } from "@/lib/screener/screen";

describe("local CSV screener", () => {
  it("parses quoted headers, groups symbols and sorts daily candles", () => {
    const histories = parseScreenerCsv([
      '"Symbol",Date,Open,High,Low,Close,Volume',
      "TCS,2024-01-02,100,105,98,103,1000",
      "INFY,2024-01-01,200,205,198,203,1200",
      "TCS,2024-01-01,99,102,97,100,900",
    ].join("\r\n"));

    expect(histories.map((history) => history.symbol)).toEqual(["TCS", "INFY"]);
    expect(histories[0].candles.map((candle) => candle.ts)).toEqual(["2024-01-01", "2024-01-02"]);
  });

  it("applies SMA filters and reports histories that are too short", () => {
    const histories = parseScreenerCsv([
      "symbol,date,open,high,low,close",
      ...Array.from({ length: 20 }, (_, index) => {
        const close = index === 19 ? 120 : 100;
        const date = new Date(Date.UTC(2024, 0, index + 1)).toISOString().slice(0, 10);
        return `TCS,${date},${close},${close},${close},${close}`;
      }),
      "INFY,2024-01-01,100,100,100,100",
    ].join("\n"));

    const result = screenHistories(histories, { closeAboveSma20: true, rsiBelow: null });
    expect(result.matches.map((match) => match.symbol)).toEqual(["TCS"]);
    expect(result.matches[0].sma20).toBeCloseTo(101);
    expect(result.insufficientHistory).toBe(1);
  });

  it("rejects malformed, duplicate, and impossible OHLC rows", () => {
    expect(() => parseScreenerCsv("symbol,date,open,high,low,close\nTCS,2024-02-30,1,2,0.5,1")).toThrow(ScreenerCsvError);
    expect(() => parseScreenerCsv("symbol,date,open,high,low,close\nTCS,2024-01-01,1,1,1,1\nTCS,2024-01-01,1,1,1,1")).toThrow(/Duplicate candle/);
    expect(() => parseScreenerCsv("symbol,date,open,high,low,close\nTCS,2024-01-01,1,0.9,0.8,1")).toThrow(/invalid OHLC/);
    expect(() => parseScreenerCsv("symbol,symbol,date,open,high,low,close\nTCS,TCS,2024-01-01,1,1,1,1")).toThrow(/duplicate column/);
    expect(() => parseScreenerCsv('symbol,date,open,high,low,close\nT"CS,2024-01-01,1,1,1,1')).toThrow(/quote in an unquoted/);
  });
});
