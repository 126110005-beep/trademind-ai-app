import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({
  CSRF_COOKIE: "tm_csrf",
  getSessionUser,
}));

import { prisma } from "@/lib/prisma";
import { GET } from "@/app/api/demo-inbox/route";

function request(email: string) {
  return new NextRequest(
    `http://localhost/api/demo-inbox?email=${encodeURIComponent(email)}`,
    { headers: { "x-forwarded-for": "198.51.100.20" } }
  );
}

describe("demo inbox endpoint", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    getSessionUser.mockReset();
  });

  it("requires a session before querying for token metadata", async () => {
    getSessionUser.mockResolvedValue(null);
    const findMany = vi.spyOn(prisma.verificationToken, "findMany");

    const response = await GET(request("owner@example.com"), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("does not return metadata for another user's email", async () => {
    getSessionUser.mockResolvedValue({
      id: "owner-id",
      email: "owner@example.com",
      name: "Owner",
      emailVerified: false,
      riskAcknowledgedAt: null,
      killSwitch: false,
    });
    const findMany = vi.spyOn(prisma.verificationToken, "findMany");

    const response = await GET(request("other@example.com"), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ demo: true, items: [] });
    expect(findMany).not.toHaveBeenCalled();
  });
});
