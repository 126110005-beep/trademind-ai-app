import { describe, expect, it } from "vitest";
import { getMarketStatus } from "@/lib/market/data";

describe("market status clock", () => {
  it("reports weekend closure and the next Monday open", () => {
    const status = getMarketStatus(new Date("2024-01-06T04:30:00.000Z"));

    expect(status).toMatchObject({
      state: "WEEKEND",
      label: "Markets closed (weekend)",
      nextChangeAt: "2024-01-08T09:15:00+05:30",
      asOf: "2024-01-06T04:30:00.000Z",
    });
  });

  it.each([
    ["before pre-open", "2024-01-08T03:29:00.000Z", "CLOSED", "2024-01-08T09:15:00+05:30"],
    ["during pre-open", "2024-01-08T03:30:00.000Z", "PRE_OPEN", "2024-01-08T09:15:00+05:30"],
    ["at regular open", "2024-01-08T03:45:00.000Z", "OPEN", "2024-01-08T15:30:00+05:30"],
    ["at regular close on Friday", "2024-01-05T10:00:00.000Z", "CLOSED", "2024-01-08T09:15:00+05:30"],
  ] as const)("reports %s in IST", (_label, time, state, nextChangeAt) => {
    expect(getMarketStatus(new Date(time))).toMatchObject({ state, nextChangeAt });
  });
});
