import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/crypto";
import { verifyEmailSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { ensureUserDefaults } from "@/lib/orders/service";
import { ApiError, assertCsrf, enforceRateLimit, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "verify", 20, 3600);
  await assertCsrf(req);
  const { token } = await parseBody(req, verifyEmailSchema);

  const row = await prisma.verificationToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!row || row.purpose !== "EMAIL_VERIFY") {
    throw new ApiError(400, "BAD_TOKEN", "This verification link is invalid");
  }
  if (row.usedAt || row.expiresAt < new Date()) {
    throw new ApiError(400, "TOKEN_EXPIRED", "This verification link has expired. Request a new one from settings.");
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { emailVerified: true } }),
    prisma.verificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
  ]);
  await ensureUserDefaults(row.userId);
  await audit({ userId: row.userId, category: "AUTH", action: "AUTH.EMAIL_VERIFIED" });

  return jsonOk({ ok: true });
});

export { POST };
