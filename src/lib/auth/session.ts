import { cookies } from "next/headers";
import { addDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { hashToken, randomToken } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import type { User } from "@prisma/client";

export const SESSION_COOKIE = "tm_session";
export const CSRF_COOKIE = "tm_csrf";
const SESSION_DAYS = 7;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  riskAcknowledgedAt: Date | null;
  killSwitch: boolean;
}

/**
 * Creates a DB-backed session. The cookie holds an opaque random token; the
 * database stores only its SHA-256 hash. Sessions are revocable and never
 * contain user data, so they are safe for the client to hold.
 */
export async function createSession(
  userId: string,
  meta: { ip?: string; userAgent?: string } = {}
): Promise<string> {
  const token = randomToken(32);
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: addDays(new Date(), SESSION_DAYS),
      ip: meta.ip ?? "",
      userAgent: (meta.userAgent ?? "").slice(0, 200),
    },
  });
  const jar = await cookies();
  const secure = getEnv().APP_URL.startsWith("https");
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  // CSRF double-submit token: readable by JS, must be echoed in a header on
  // every mutating request.
  jar.set(CSRF_COOKIE, randomToken(16), {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  return token;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt < new Date()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  const u: User = session.user;
  if (u.deletedAt) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    emailVerified: u.emailVerified,
    riskAcknowledgedAt: u.riskAcknowledgedAt,
    killSwitch: u.killSwitch,
  };
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session
      .delete({ where: { tokenHash: hashToken(token) } })
      .catch(() => {});
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(CSRF_COOKIE);
}

export async function destroyAllSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}
