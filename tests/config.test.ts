import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

/** Configuration is read once per process, so load a fresh copy for each case. */
async function withEnv(vars: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  return { ...(await import("@/lib/env")), ...(await import("@/lib/crypto")) };
}

describe("secrets", () => {
  it("refuses the public example values", async () => {
    const { checkEnv } = await withEnv({
      SESSION_SECRET: "change-me-generate-a-long-random-string",
      TOKEN_ENCRYPTION_KEY: "change-me-generate-32-bytes-of-hex",
    });
    const { ok, errors } = checkEnv();
    expect(ok).toBe(false);
    expect(errors.join()).toMatch(/SESSION_SECRET is still the example value.*TOKEN_ENCRYPTION_KEY is still the example value/);
  });

  it.each([
    ["64 hex characters", "0123456789abcdef".repeat(4)],
    ["base64, as printed by openssl rand -base64 32", "q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA="],
  ])("encrypts broker tokens with a key of %s", async (_, key) => {
    const { checkEnv, sealToken, openToken } = await withEnv({ TOKEN_ENCRYPTION_KEY: key });
    expect(checkEnv().ok).toBe(true);
    expect(openToken(sealToken("access-token"))).toBe("access-token");
  });
});
