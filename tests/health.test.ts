import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as dbModule from "@/lib/prisma";
import { GET } from "@/app/api/health/route";

describe("health endpoint", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports degraded configuration instead of throwing when required config is invalid", async () => {
    const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "";
    vi.spyOn(dbModule, "pingDatabase").mockRejectedValue(new Error("database unavailable"));

    try {
      const response = await GET(
        new NextRequest("http://localhost/api/health"),
        { params: Promise.resolve({}) }
      );
      const body = await response.json();

      expect(response.status).toBe(503);
      expect(body.status).toBe("degraded");
      expect(body.config.errors).toContain(
        "NEXT_PUBLIC_SUPABASE_URL: NEXT_PUBLIC_SUPABASE_URL must be a valid URL"
      );
      expect(body.demoMode).toBe(true);
      expect(body.liveTradingEnabled).toBe(false);
    } finally {
      if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
      if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    }
  });
});
