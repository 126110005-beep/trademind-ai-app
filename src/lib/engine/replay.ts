import type { Trade } from "./types";

export function replayEventsAt(date: string, trades: Trade[]): { entries: Trade[]; exits: Trade[] } {
  const day = date.slice(0, 10);
  return {
    entries: trades.filter((trade) => trade.entryTs.slice(0, 10) === day),
    exits: trades.filter((trade) => trade.exitTs.slice(0, 10) === day),
  };
}
