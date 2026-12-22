export interface PaperJournalEntry {
  fillId: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  at: string;
  thesis: string;
  tags: string[];
  review: string;
  updatedAt: string;
}

export function parseJournalEntries(raw: string | null): PaperJournalEntry[] {
  if (raw === null) return [];

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Saved journal data is not valid JSON.");
  }

  if (!Array.isArray(value) || !value.every(isJournalEntry)) {
    throw new Error("Saved journal data has an unsupported format.");
  }
  return value;
}

export function upsertJournalEntry(
  entries: PaperJournalEntry[],
  next: PaperJournalEntry
): PaperJournalEntry[] {
  if (!isJournalEntry(next)) throw new Error("Journal entry is invalid.");
  const index = entries.findIndex((entry) => entry.fillId === next.fillId);
  if (index < 0) return [next, ...entries];
  return entries.map((entry, entryIndex) => entryIndex === index ? next : entry);
}

function isJournalEntry(value: unknown): value is PaperJournalEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.fillId === "string" && entry.fillId.length > 0 &&
    typeof entry.symbol === "string" && /^[A-Z0-9._-]{1,32}$/.test(entry.symbol) &&
    (entry.side === "BUY" || entry.side === "SELL") &&
    Number.isInteger(entry.quantity) && Number(entry.quantity) > 0 &&
    typeof entry.price === "number" && Number.isFinite(entry.price) && entry.price > 0 &&
    typeof entry.at === "string" && Number.isFinite(Date.parse(entry.at)) &&
    typeof entry.thesis === "string" && entry.thesis.length <= 2_000 &&
    Array.isArray(entry.tags) && entry.tags.length <= 10 &&
    entry.tags.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 30) &&
    typeof entry.review === "string" && entry.review.length <= 2_000 &&
    typeof entry.updatedAt === "string" && Number.isFinite(Date.parse(entry.updatedAt))
  );
}
