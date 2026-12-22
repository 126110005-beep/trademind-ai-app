import { describe, expect, it } from "vitest";
import { parseJournalEntries, upsertJournalEntry, type PaperJournalEntry } from "@/lib/journal/storage";

const entry = (fillId: string, thesis = "test thesis"): PaperJournalEntry => ({
  fillId,
  symbol: "TCS",
  side: "BUY",
  quantity: 5,
  price: 100,
  at: "2024-01-02T00:00:00.000Z",
  thesis,
  tags: ["trend"],
  review: "",
  updatedAt: "2024-01-02T00:00:00.000Z",
});

describe("browser paper journal storage", () => {
  it("parses valid entries and treats a missing key as empty", () => {
    expect(parseJournalEntries(null)).toEqual([]);
    expect(parseJournalEntries(JSON.stringify([entry("fill-1")]))).toEqual([entry("fill-1")]);
  });

  it("rejects malformed saved data and replaces notes by fill id", () => {
    expect(() => parseJournalEntries("{bad json")).toThrow(/not valid JSON/);
    expect(() => parseJournalEntries(JSON.stringify([{ ...entry("fill-1"), quantity: 0 }]))).toThrow(/unsupported format/);
    expect(upsertJournalEntry([entry("fill-1")], entry("fill-1", "updated"))).toEqual([entry("fill-1", "updated")]);
  });
});
