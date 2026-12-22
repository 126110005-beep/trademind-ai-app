import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getInstruments } = vi.hoisted(() => ({
  getInstruments: vi.fn(),
}));

vi.mock("@/lib/market/data", () => ({
  getInstruments,
  marketDataSourceLabel: () => "YAHOO_LIVE",
}));

import { GET } from "@/app/api/instruments/route";

const routeContext = { params: Promise.resolve({}) };

describe("instruments endpoint query validation", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("rejects non-numeric limits instead of returning an internal error", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/instruments?limit=abc"),
      routeContext
    );

    expect(response.status).toBe(400);
    expect(getInstruments).not.toHaveBeenCalled();
  });

  it("rejects negative limits", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/instruments?limit=-1"),
      routeContext
    );

    expect(response.status).toBe(400);
    expect(getInstruments).not.toHaveBeenCalled();
  });

  it("caps large limits at 200 and defaults missing limits to 100", async () => {
    getInstruments.mockResolvedValue([]);

    const large = await GET(
      new NextRequest("http://localhost/api/instruments?limit=10000"),
      routeContext
    );
    const defaulted = await GET(
      new NextRequest("http://localhost/api/instruments"),
      routeContext
    );

    expect(large.status).toBe(200);
    expect(defaulted.status).toBe(200);
    expect(getInstruments).toHaveBeenNthCalledWith(1, undefined, 200);
    expect(getInstruments).toHaveBeenNthCalledWith(2, undefined, 100);
  });
});
