import { describe, expect, it } from "vitest";
import { replayEventsAt } from "@/lib/engine/replay";
import type { Trade } from "@/lib/engine/types";

const trade = (entryTs: string, exitTs: string): Trade => ({
  side: "LONG",
  entryTs,
  entryPrice: 100,
  exitTs,
  exitPrice: 105,
  qty: 10,
  grossPnl: 50,
  charges: 2,
  netPnl: 48,
  returnPct: 4.8,
  entryReason: "entry condition",
  exitReason: "exit condition",
  holdingDays: 1,
  entrySignalValues: {},
  exitSignalValues: {},
});

describe("backtest replay events", () => {
  it("matches entry and exit events to daily bars", () => {
    const trades = [
      trade("2024-01-02T00:00:00.000Z", "2024-01-03T00:00:00.000Z"),
      trade("2024-01-03T00:00:00.000Z", "2024-01-05T00:00:00.000Z"),
    ];

    expect(replayEventsAt("2024-01-03", trades)).toEqual({
      entries: [trades[1]],
      exits: [trades[0]],
    });
    expect(replayEventsAt("2024-01-04", trades)).toEqual({ entries: [], exits: [] });
  });
});
