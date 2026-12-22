/**
 * IST (+05:30) wall-clock helpers.
 *
 * Shifting by a fixed +5h30m and reading with UTC getters yields the true IST
 * clock on ANY host timezone. The previous inline formula also added
 * `getTimezoneOffset()`, which cancelled the shift on hosts already running in
 * IST (and skewed others) — market status and candle-freshness checks misread
 * the clock there.
 */
const IST_OFFSET_MS = 330 * 60_000;

/** Date shifted so its UTC getters read IST wall-clock. */
export function istShifted(now: Date = new Date()): Date {
  return new Date(now.getTime() + IST_OFFSET_MS);
}

/** IST calendar date, e.g. "2026-12-21". */
export function istDateString(now: Date = new Date()): string {
  return istShifted(now).toISOString().slice(0, 10);
}
