import type { Candle } from "@/lib/engine/types";

export const MAX_SCREENER_FILE_BYTES = 5 * 1024 * 1024;
const MAX_SCREENER_ROWS = 50_000;

export interface ScreenerHistory {
  symbol: string;
  candles: Candle[];
}

export class ScreenerCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScreenerCsvError";
  }
}

export function parseScreenerCsv(text: string): ScreenerHistory[] {
  if (new TextEncoder().encode(text).byteLength > MAX_SCREENER_FILE_BYTES) {
    throw new ScreenerCsvError("CSV files must be 5 MB or smaller.");
  }

  const records = parseRecords(text.replace(/^\uFEFF/, ""));
  if (records.length < 2) throw new ScreenerCsvError("The CSV needs a header and at least one candle row.");

  const headers = records[0].map((header) => header.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) {
    throw new ScreenerCsvError("The CSV contains duplicate column names.");
  }
  const columns = new Map(headers.map((header, index) => [header, index]));
  const required = ["symbol", "date", "open", "high", "low", "close"];
  const missing = required.filter((header) => !columns.has(header));
  if (missing.length) {
    throw new ScreenerCsvError(`Missing required CSV column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`);
  }

  const grouped = new Map<string, Candle[]>();
  const seen = new Set<string>();

  for (let index = 1; index < records.length; index++) {
    const cells = records[index];
    const rowNumber = index + 1;
    if (cells.length !== headers.length) {
      throw new ScreenerCsvError(`Row ${rowNumber} has ${cells.length} columns; expected ${headers.length}.`);
    }

    const read = (name: string) => cells[columns.get(name)!].trim();
    const symbol = read("symbol").toUpperCase();
    if (!/^[A-Z0-9._-]{1,32}$/.test(symbol)) {
      throw new ScreenerCsvError(`Row ${rowNumber} has an invalid symbol.`);
    }

    const date = read("date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidDate(date)) {
      throw new ScreenerCsvError(`Row ${rowNumber} must use a valid YYYY-MM-DD date.`);
    }

    const open = readNumber(read("open"), "open", rowNumber);
    const high = readNumber(read("high"), "high", rowNumber);
    const low = readNumber(read("low"), "low", rowNumber);
    const close = readNumber(read("close"), "close", rowNumber);
    const volume = columns.has("volume") && read("volume") !== ""
      ? readNumber(read("volume"), "volume", rowNumber, true)
      : 0;

    if (
      open <= 0 || high <= 0 || low <= 0 || close <= 0 ||
      high < Math.max(open, close, low) || low > Math.min(open, close, high)
    ) {
      throw new ScreenerCsvError(`Row ${rowNumber} has invalid OHLC values.`);
    }

    const key = `${symbol}\u0000${date}`;
    if (seen.has(key)) throw new ScreenerCsvError(`Duplicate candle for ${symbol} on ${date}.`);
    seen.add(key);

    const candles = grouped.get(symbol) ?? [];
    candles.push({ ts: date, open, high, low, close, volume });
    grouped.set(symbol, candles);
  }

  return Array.from(grouped, ([symbol, candles]) => ({
    symbol,
    candles: candles.sort((a, b) => a.ts.localeCompare(b.ts)),
  }));
}

function readNumber(value: string, column: string, row: number, allowZero = false): number {
  const number = Number(value);
  if (!value || !Number.isFinite(number) || (allowZero ? number < 0 : number <= 0)) {
    throw new ScreenerCsvError(`Row ${row} has an invalid ${column} value.`);
  }
  return number;
}

function isValidDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseRecords(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let quoteClosed = false;

  const pushRow = () => {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) {
      rows.push(row);
      if (rows.length > MAX_SCREENER_ROWS + 1) {
        throw new ScreenerCsvError(`CSV files may contain at most ${MAX_SCREENER_ROWS} data rows.`);
      }
    }
    row = [];
    field = "";
    quoteClosed = false;
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "\"") {
      if (quoted && text[index + 1] === "\"") {
        field += "\"";
        index++;
      } else if (quoted) {
        quoted = false;
        quoteClosed = true;
      } else if (field === "") {
        quoted = true;
      } else {
        throw new ScreenerCsvError("The CSV contains a quote in an unquoted field.");
      }
    } else if (char === "," && !quoted) {
      row.push(field);
      field = "";
      quoteClosed = false;
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index++;
      pushRow();
    } else {
      if (!quoted && quoteClosed && !/\s/.test(char)) {
        throw new ScreenerCsvError("The CSV contains characters after a quoted field.");
      }
      field += char;
    }
  }

  if (quoted) throw new ScreenerCsvError("The CSV contains an unclosed quoted field.");
  if (field !== "" || row.length > 0) pushRow();
  return rows;
}
