import { istShifted } from "@/lib/ist";

export type MarketStatus = {
  state: "PRE_OPEN" | "OPEN" | "CLOSED" | "WEEKEND";
  label: string;
  nextChangeAt: string | null;
  asOf: string;
};

/** NSE regular session: 09:15–15:30 IST, Mon–Fri. */
export function getMarketStatus(now = new Date()): MarketStatus {
  const ist = istShifted(now);
  const dow = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const mk = (mins: number, addDays = 0) => {
    const d = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + addDays, 0, mins)
    );
    return `${d.toISOString().slice(0, 10)}T${String(d.getUTCHours()).padStart(2, "0")}:${String(
      d.getUTCMinutes()
    ).padStart(2, "0")}:00+05:30`;
  };

  if (dow === 0 || dow === 6) {
    const addDays = dow === 6 ? 2 : 1;
    return {
      state: "WEEKEND",
      label: "Markets closed (weekend)",
      nextChangeAt: mk(555, addDays),
      asOf: ist.toISOString(),
    };
  }
  if (minutes < 540) {
    return {
      state: "CLOSED",
      label: "Pre-market · opens 09:15 IST",
      nextChangeAt: mk(555),
      asOf: ist.toISOString(),
    };
  }
  if (minutes < 555) {
    return {
      state: "PRE_OPEN",
      label: "Pre-open session",
      nextChangeAt: mk(555),
      asOf: ist.toISOString(),
    };
  }
  if (minutes < 930) {
    return {
      state: "OPEN",
      label: "Markets open · closes 15:30 IST",
      nextChangeAt: mk(930),
      asOf: ist.toISOString(),
    };
  }

  return {
    state: "CLOSED",
    label: "Markets closed · opens 09:15 IST",
    nextChangeAt: mk(555, dow === 5 ? 3 : 1),
    asOf: ist.toISOString(),
  };
}
