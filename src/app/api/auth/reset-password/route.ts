import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/crypto";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { resetPasswordSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { destroyAllSessions } from "@/lib/auth/session";
import { ApiError, assertCsrf, enforceRateLimit, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "reset", 10, 3600);
  await assertCsrf(req);
  const { token, password } = await parseBody(req, resetPasswordSchema);

  const row = await prisma.verificationToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!row || row.purpose !== "PASSWORD_RESET") {
    throw new ApiError(400, "BAD_TOKEN", "This reset link is invalid");
  }
  if (row.usedAt || row.expiresAt < new Date()) {
    throw new ApiError(400, "TOKEN_EXPIRED", "This reset link has expired. Request a new one.");
  }
  const same = await verifyPassword(password, row.user.passwordHash);
  if (same) {
    throw new ApiError(422, "PASSWORD_SAME", "Choose a password different from your current one");
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: row.userId },
      data: { passwordHash: await hashPassword(password) },
    }),
    prisma.verificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
  ]);
  // Security: invalidate every existing session after a password reset.
  await destroyAllSessions(row.userId);
  await audit({ userId: row.userId, category: "AUTH", action: "AUTH.PASSWORD_RESET" });

  return jsonOk({ ok: true });
});

export { POST };
