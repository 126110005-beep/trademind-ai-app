import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { resend } = vi.hoisted(() => ({ resend: vi.fn() }));
const { loggerWarn } = vi.hoisted(() => ({ loggerWarn: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { resend } }),
}));

vi.mock("@/lib/log", () => ({
  logger: { info: vi.fn(), warn: loggerWarn, error: vi.fn() },
}));

import { POST } from "@/app/api/auth/resend-verification/route";

function request(email: unknown, ip: string) {
  return new NextRequest("http://localhost/api/auth/resend-verification", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: "tm_csrf=test-token",
      "x-csrf-token": "test-token",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify({ email }),
  });
}

describe("resend verification endpoint", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("allows an unauthenticated pending user to request a verification email", async () => {
    resend.mockResolvedValue({ error: null });

    const response = await POST(request("Pending@Example.com", "198.51.100.10"), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      message: "If the account is awaiting verification, a new link will be sent.",
    });
    expect(resend).toHaveBeenCalledWith({
      type: "signup",
      email: "pending@example.com",
      options: { emailRedirectTo: "http://localhost:3000/auth/callback?next=/onboarding" },
    });
  });

  it("returns the same response and logs provider errors without exposing account status", async () => {
    resend.mockResolvedValue({
      error: { code: "user_not_found", message: "No user for this email" },
    });

    const response = await POST(request("unknown@example.com", "198.51.100.11"), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      message: "If the account is awaiting verification, a new link will be sent.",
    });
    expect(loggerWarn).toHaveBeenCalledWith("verification_resend_failed", {
      code: "user_not_found",
    });
  });

  it("rejects malformed email input", async () => {
    const response = await POST(request("not-an-email", "198.51.100.12"), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(400);
    expect(resend).not.toHaveBeenCalled();
  });
});
