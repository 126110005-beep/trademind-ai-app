import type { User as AuthUser } from "@supabase/supabase-js";
import type { User as LocalUser } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hmac, randomToken, safeEqual } from "@/lib/crypto";
import { ensureUserDefaults } from "@/lib/orders/service";
import { verifyPassword } from "@/lib/auth/password";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** CSRF double-submit cookie. Readable by JS, echoed as x-csrf-token. */
export const CSRF_COOKIE = "tm_csrf";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  riskAcknowledgedAt: Date | null;
  killSwitch: boolean;
}

/**
 * app_metadata key naming the older local account a Supabase user may take over.
 * Only the service-role key can write app_metadata, so a user cannot set it.
 */
const LEGACY_OWNER_KEY = "legacy_user_id";

/** Someone signed in with an email that belongs to an account they have not proved is theirs. */
export class AccountConflictError extends Error {
  readonly status = 409;
  readonly code = "EMAIL_IN_USE";
  constructor() {
    super(
      'An older account already uses this email. Use "Forgot password" to prove the email is yours, and your earlier data will be attached.'
    );
  }
}

/** Cookie that carries the email proof from the reset link to the reset form. */
export const EMAIL_PROOF_COOKIE = "tm_email_proof";
export const EMAIL_PROOF_TTL_SEC = 2 * 3600;

type AccountRef = Pick<LocalUser, "id" | "email">;

const signEmailProof = (account: AccountRef, expires: number) =>
  hmac(`email-proof:${account.id}:${account.email.toLowerCase()}:${expires}`);

/**
 * Put this only in an email sent to the account's own address. Whoever returns
 * it can read that mailbox. It is tied to one account and one address, so a
 * proof for your own address is worth nothing for somebody else's.
 */
export function createEmailProof(account: AccountRef): string {
  const expires = Math.floor(Date.now() / 1000) + EMAIL_PROOF_TTL_SEC;
  return `${expires}.${signEmailProof(account, expires)}`;
}

function emailProofIsValid(proof: string | undefined, account: AccountRef): boolean {
  const [expires, signature] = (proof ?? "").split(".");
  if (!signature || !(Number(expires) > Date.now() / 1000)) return false;
  return safeEqual(signature, signEmailProof(account, Number(expires)));
}

function displayName(authUser: AuthUser): string {
  const raw = authUser.user_metadata?.name ?? authUser.user_metadata?.full_name;
  return typeof raw === "string" ? raw.trim().slice(0, 80) : "";
}

/**
 * Moves a pre-Supabase local account (and all its rows) to the Supabase Auth
 * user id, so existing app data stays attached after the upgrade.
 *
 * Uses a batch transaction (single round-trip) instead of an interactive
 * callback transaction: Supabase's transaction pooler can drop interactive
 * transactions with "Transaction not found".
 */
async function rekeyLegacyUser(
  legacy: LocalUser,
  newId: string,
  verified: boolean,
  metaName: string
): Promise<LocalUser> {
  const email = legacy.email.toLowerCase();
  const ops = [
    prisma.user.create({
      data: {
        id: newId,
        email: `migrating-${newId}@pending.local`,
        passwordHash: "",
        name: metaName || legacy.name,
        emailVerified: verified || legacy.emailVerified,
        riskAcknowledgedAt: legacy.riskAcknowledgedAt,
        riskVersion: legacy.riskVersion,
        killSwitch: legacy.killSwitch,
        telegramChatId: legacy.telegramChatId,
        emailAlertsEnabled: legacy.emailAlertsEnabled,
        createdAt: legacy.createdAt,
      },
    }),
    prisma.session.deleteMany({ where: { userId: legacy.id } }),
    prisma.verificationToken.deleteMany({ where: { userId: legacy.id } }),
    prisma.watchlist.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.backtestRun.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.savedStrategy.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.order.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.fill.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.position.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.portfolioAccount.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.auditLog.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.alert.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.notification.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.riskSetting.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.brokerConnection.updateMany({ where: { userId: legacy.id }, data: { userId: newId } }),
    prisma.user.delete({ where: { id: legacy.id } }),
    prisma.user.update({
      where: { id: newId },
      // Both columns are unique, so they are free only once the old row is gone.
      data: { email, emailVerified: verified || legacy.emailVerified, webhookToken: legacy.webhookToken },
    }),
  ];
  const results = await prisma.$transaction(ops);
  return results[results.length - 1] as LocalUser;
}

/**
 * Mirrors a Supabase Auth user into the local User table (same id).
 *
 * A local row that already owns the email (pre-Supabase account) is re-keyed,
 * but only with proof that this person owns that account: either the server
 * created the Supabase user for it (after the old password matched, or for a
 * password reset), or they hold the proof from a reset email. Sharing the email
 * is not proof, and neither is a confirmed email: with auto-confirm on, anyone
 * can register any address. Throws AccountConflictError without proof.
 */
export async function ensureLocalUser(
  authUser: AuthUser,
  opts: { emailProof?: string } = {}
): Promise<LocalUser | null> {
  const email = authUser.email?.trim().toLowerCase();
  if (!email) return null;
  const verified = !!authUser.email_confirmed_at;
  const metaName = displayName(authUser);

  const byId = await prisma.user.findUnique({ where: { id: authUser.id } });
  if (byId) {
    if (byId.deletedAt) return byId;
    if (byId.email !== email || byId.emailVerified !== verified || (!byId.name && metaName)) {
      return prisma.user.update({
        where: { id: byId.id },
        data: {
          email,
          emailVerified: verified,
          ...(byId.name || !metaName ? {} : { name: metaName }),
        },
      });
    }
    return byId;
  }

  const byEmail = await prisma.user.findUnique({ where: { email } });
  if (byEmail) {
    if (byEmail.deletedAt) return byEmail;
    if (authUser.app_metadata?.[LEGACY_OWNER_KEY] !== byEmail.id && !emailProofIsValid(opts.emailProof, byEmail)) {
      throw new AccountConflictError();
    }
    const moved = await rekeyLegacyUser(byEmail, authUser.id, verified, metaName);
    await ensureUserDefaults(moved.id);
    return moved;
  }

  const created = await prisma.user.create({
    data: {
      id: authUser.id,
      email,
      passwordHash: "",
      name: metaName,
      emailVerified: verified,
    },
  });
  await ensureUserDefaults(created.id);
  return created;
}

/** Returns the Supabase Auth user for the current request, if signed in. */
export async function getSupabaseAuthUser(): Promise<AuthUser | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const authUser = await getSupabaseAuthUser();
  if (!authUser) return null;
  const local = await ensureLocalUser(authUser).catch((e) => {
    if (e instanceof AccountConflictError) return null;
    throw e;
  });
  if (!local || local.deletedAt) return null;
  return {
    id: local.id,
    email: local.email,
    name: local.name,
    emailVerified: local.emailVerified,
    riskAcknowledgedAt: local.riskAcknowledgedAt,
    killSwitch: local.killSwitch,
  };
}

export async function destroySession(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
}

/**
 * Migration path for accounts created before Supabase Auth: verifies the old
 * bcrypt password and creates the matching Supabase Auth user (confirmed).
 * Returns true when the caller can retry Supabase sign-in.
 */
export async function migrateLegacyAuthAccount(
  email: string,
  password: string
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  if (!admin) return false;
  const legacy = await prisma.user.findUnique({ where: { email } });
  if (!legacy || legacy.deletedAt || !legacy.passwordHash.startsWith("$2")) return false;
  const ok = await verifyPassword(password, legacy.passwordHash).catch(() => false);
  if (!ok) return false;
  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: legacy.name },
    app_metadata: { [LEGACY_OWNER_KEY]: legacy.id }, // the old password matched
  });
  if (error) return false;
  return true;
}

/**
 * Ensures a local account with this email exists in Supabase Auth too, so
 * password-reset emails work for pre-Supabase accounts. Existing Supabase
 * users are left untouched (createUser error is ignored).
 */
export async function backfillSupabaseAccount(localUser: Pick<LocalUser, "id" | "email" | "name">): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  await admin.auth.admin
    .createUser({
      email: localUser.email,
      password: `Tmp-${randomToken(24)}`,
      email_confirm: true,
      user_metadata: { name: localUser.name },
      // Nobody knows this password, so only the mailbox owner can get in.
      app_metadata: { [LEGACY_OWNER_KEY]: localUser.id },
    })
    .catch(() => undefined);
}
