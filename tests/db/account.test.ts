import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import type { User as AuthUser } from "@supabase/supabase-js";

/** A Supabase project small enough to read: users by email, and who is signed in. */
const sb = vi.hoisted(() => ({
  users: new Map<string, { id: string; password: string; app_metadata: Record<string, unknown> }>(),
  signedInAs: null as string | null,
  sentLinks: [] as { to: string; url: string }[],
}));

const authUser = (email: string) => {
  const u = sb.users.get(email);
  return u
    ? { id: u.id, email, app_metadata: u.app_metadata, user_metadata: {}, email_confirmed_at: "2026-12-01T00:00:00Z" }
    : null;
};
const fail = (message: string) => ({ data: { user: null, session: null }, error: { message } });

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signUp: async ({ email, password }: { email: string; password: string }) => {
        if (sb.users.has(email)) return { data: { user: { identities: [] } }, error: null };
        sb.users.set(email, { id: crypto.randomUUID(), password, app_metadata: {} });
        sb.signedInAs = email; // auto-confirm, as in the hosted project
        return { data: { user: { ...authUser(email), identities: [{}] }, session: {} }, error: null };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        if (sb.users.get(email)?.password !== password) return fail("Invalid login credentials");
        sb.signedInAs = email;
        return { data: { user: authUser(email) }, error: null };
      },
      resetPasswordForEmail: async (email: string, { redirectTo }: { redirectTo: string }) => {
        if (sb.users.has(email)) sb.sentLinks.push({ to: email, url: `${redirectTo}&code=${encodeURIComponent(email)}` });
      },
      exchangeCodeForSession: async (code: string) => {
        sb.signedInAs = code;
        return { error: null };
      },
      getUser: async () => {
        const user = sb.signedInAs ? authUser(sb.signedInAs) : null;
        return user ? { data: { user }, error: null } : fail("no session");
      },
      updateUser: async ({ password }: { password: string }) => {
        sb.users.get(sb.signedInAs!)!.password = password;
        return { error: null };
      },
      signOut: async () => {
        sb.signedInAs = null;
      },
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        createUser: async (u: { email: string; password: string; app_metadata: Record<string, unknown> }) => {
          if (sb.users.has(u.email)) return { error: { message: "already registered" } };
          sb.users.set(u.email, { id: crypto.randomUUID(), password: u.password, app_metadata: u.app_metadata });
          return { error: null };
        },
        deleteUser: async () => ({ error: null }),
      },
    },
  }),
}));

import { notFound, orm } from "@/lib/prisma";
import { hashToken } from "@/lib/crypto";
import { AccountConflictError, createEmailProof, EMAIL_PROOF_COOKIE, ensureLocalUser } from "@/lib/auth/session";
import { ensureUserDefaults, placeOrder } from "@/lib/orders/service";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as deleteAccount } from "@/app/api/account/delete/route";
import { GET as authCallback } from "@/app/auth/callback/route";
import { connectUpstox, paperLimit, paperMarket, seedReliance, uniqueKey } from "./helpers";

const ctx = { params: Promise.resolve({}) };
const OLD_PASSWORD = "Old-password-1";
const NEW_PASSWORD = "New-password-1";

/** A mutating request with valid CSRF and an address of its own, so rate limits do not add up. */
function post(body: unknown, cookies: Record<string, string> = {}): NextRequest {
  const cookie = Object.entries({ tm_csrf: "t", ...cookies }).map(([k, v]) => `${k}=${v}`).join("; ");
  return new NextRequest("http://localhost/api", {
    method: "POST",
    headers: { "x-csrf-token": "t", "x-forwarded-for": uniqueKey(), cookie },
    body: JSON.stringify(body),
  });
}

/** An account from before Supabase Auth, with something worth stealing. */
async function legacyAccount() {
  const user = await orm.User.create({
      email: `${uniqueKey()}@test.local`,
      passwordHash: await bcrypt.hash(OLD_PASSWORD, 4),
      emailVerified: true,
      webhookToken: hashToken(uniqueKey()),
      telegramChatId: "12345",
    });
  await ensureUserDefaults(user.id);
  await ((await orm.PortfolioAccount.where({ userId: user.id }).updateFirst({ cash: 777 })) ?? notFound("PortfolioAccount"));
  return user;
}
const cashOf = async (userId: string) => (await orm.PortfolioAccount.where({ userId }).first())?.cash;

beforeEach(() => {
  sb.users.clear();
  sb.signedInAs = null;
  sb.sentLinks = [];
});
afterEach(() => vi.restoreAllMocks());

describe("taking over an account from before Supabase Auth", () => {
  it("is refused when the only claim is the same email address", async () => {
    const legacy = await legacyAccount();
    // Registered straight against Supabase with the public key, past our signup route.
    const attacker = { id: crypto.randomUUID(), password: "Attacker-pass-1", app_metadata: {} };
    sb.users.set(legacy.email, attacker);

    const res = await login(post({ email: legacy.email, password: attacker.password }), ctx);

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("EMAIL_IN_USE");
    expect(sb.signedInAs).toBeNull();
    expect(await cashOf(legacy.id)).toBe(777);
    expect(await orm.User.where({ id: attacker.id }).first()).toBeNull();
  });

  it("is refused at signup, also for an account that has no old password", async () => {
    const legacy = await legacyAccount();
    await ((await orm.User.where({ id: legacy.id }).updateFirst({ passwordHash: "" })) ?? notFound("User"));
    const res = await signup(post({ email: legacy.email, password: "Attacker-pass-1", name: "X", acceptRisk: true }), ctx);
    expect(res.status).toBe(409);
    expect(sb.users.size).toBe(0);
  });

  it("is refused with a proof for another account, a forged one, or an expired one", async () => {
    const legacy = await legacyAccount();
    const other = await legacyAccount();
    const attacker = { id: crypto.randomUUID(), email: legacy.email, app_metadata: {}, user_metadata: {} } as unknown as AuthUser;
    const old = Date.now() - 3 * 3600_000;
    const now = vi.spyOn(Date, "now").mockReturnValue(old);
    const expired = createEmailProof(legacy);
    now.mockRestore();
    const [expires] = createEmailProof(legacy).split(".");

    for (const emailProof of [createEmailProof(other), expired, `${expires}.${"0".repeat(64)}`, expires, "", undefined]) {
      await expect(ensureLocalUser(attacker, { emailProof })).rejects.toThrow(AccountConflictError);
    }
    expect(await cashOf(legacy.id)).toBe(777);
  });

  it("works with the old password, and moves everything", async () => {
    const legacy = await legacyAccount();
    const res = await login(post({ email: legacy.email, password: OLD_PASSWORD }), ctx);
    expect(res.status).toBe(200);

    const { user } = await res.json();
    expect(user.id).toBe(sb.users.get(legacy.email)!.id);
    expect(await cashOf(user.id)).toBe(777);
    expect(await orm.User.where({ id: user.id }).first()).toMatchObject({
      email: legacy.email,
      webhookToken: legacy.webhookToken,
      telegramChatId: "12345",
    });
    expect(await orm.User.where({ id: legacy.id }).first()).toBeNull();
  });

  /** Forgot password → open the emailed link → choose a new password. */
  async function recoverByEmail(email: string) {
    await forgotPassword(post({ email }), ctx);
    const link = sb.sentLinks.at(-1)!;
    expect(link.to).toBe(email);
    const opened = await authCallback(new NextRequest(link.url));
    expect(new URL(opened.headers.get("location")!).pathname).toBe("/reset-password");
    const proof = opened.cookies.get(EMAIL_PROOF_COOKIE)!.value;
    return resetPassword(post({ password: NEW_PASSWORD }, { [EMAIL_PROOF_COOKIE]: proof }), ctx);
  }

  it("works through a password reset", async () => {
    const legacy = await legacyAccount();
    expect((await recoverByEmail(legacy.email)).status).toBe(200);
    expect(await cashOf(sb.users.get(legacy.email)!.id)).toBe(777);
  });

  it("works for the owner after a password reset even if a stranger registered the email first", async () => {
    const legacy = await legacyAccount();
    sb.users.set(legacy.email, { id: crypto.randomUUID(), password: "Attacker-pass-1", app_metadata: {} });

    expect((await recoverByEmail(legacy.email)).status).toBe(200);

    expect(await cashOf(sb.users.get(legacy.email)!.id)).toBe(777);
    expect((await login(post({ email: legacy.email, password: "Attacker-pass-1" }), ctx)).status).toBe(401);
    expect((await login(post({ email: legacy.email, password: NEW_PASSWORD }), ctx)).status).toBe(200);
  });
});

describe("deleting an account", () => {
  async function signedInUser() {
    const email = `${uniqueKey()}@test.local`;
    const res = await signup(post({ email, password: NEW_PASSWORD, name: "Asha", acceptRisk: true }), ctx);
    const { user } = await res.json();
    return { email, user: { ...user, emailVerified: true, riskAcknowledgedAt: null, killSwitch: false } };
  }
  const remove = (email: string) => deleteAccount(post({ email, password: NEW_PASSWORD, confirm: "DELETE" }), ctx);

  it("removes everything that identifies the user or could still act for them", async () => {
    await seedReliance();
    const { email, user } = await signedInUser();
    await connectUpstox(user.id);
    await ((await orm.User.where({ id: user.id }).updateFirst({ webhookToken: hashToken(uniqueKey()), telegramChatId: "12345" })) ?? notFound("User"));
    await orm.Alert.create({ userId: user.id, symbol: "RELIANCE", kind: "PRICE_ABOVE", threshold: 1 });
    await orm.SavedStrategy.create({ userId: user.id, name: "S", strategyId: "custom", paramsJson: "{}", autoPaper: true });
    await orm.BacktestRun.create({ userId: user.id, label: "L", strategyId: "s", paramsJson: "{}", resultsJson: "{}", isPublic: true, publicSlug: uniqueKey(), description: "by Asha" });
    const filled = await placeOrder(user, paperMarket(), uniqueKey(), "test");
    const resting = await placeOrder(user, paperLimit(), uniqueKey(), "test");

    expect((await remove(email)).status).toBe(200);

    const where = { userId: user.id };
    expect(await orm.User.where({ id: user.id }).first()).toMatchObject({
      name: "Deleted user",
      email: `deleted-${user.id}@invalid.local`,
      webhookToken: null,
      telegramChatId: "",
      emailAlertsEnabled: false,
    });
    expect(await (await orm.BrokerConnection.where(where).aggregate((a) => ({ n: a.count() }))).n).toBe(0);
    expect(await (await orm.Alert.where(where).aggregate((a) => ({ n: a.count() }))).n).toBe(0);
    expect(await (await orm.SavedStrategy.where({ ...where, autoPaper: true }).aggregate((a) => ({ n: a.count() }))).n).toBe(0);
    expect(await orm.BacktestRun.where(where).first()).toMatchObject({ isPublic: false, publicSlug: null, description: "" });
    expect((await orm.Order.where({ id: filled.id }).first())?.status).toBe("FILLED");
    expect((await orm.Order.where({ id: resting.id }).first())?.status).toBe("CANCELLED");
  });

  it("is refused while a live order is open, because nobody would track it", async () => {
    const { email, user } = await signedInUser();
    await connectUpstox(user.id);
    await orm.Order.create({
        userId: user.id, idempotencyKey: uniqueKey(), symbol: "RELIANCE", side: "BUY", orderType: "LIMIT",
        product: "DELIVERY", quantity: 1, limitPrice: 1, mode: "LIVE", status: "ACCEPTED",
      });
    const res = await remove(email);
    expect(res.status).toBe(409);
    expect((await orm.User.where({ id: user.id }).first())?.deletedAt).toBeNull();
    expect(await (await orm.BrokerConnection.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n).toBe(1);
  });
});
