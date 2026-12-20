import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken, randomToken } from "@/lib/crypto";
import { getSessionUser } from "@/lib/auth/session";
import { sendEmail, verificationEmail } from "@/lib/mail";
import { getEnv } from "@/lib/env";
import { assertCsrf, enforceRateLimit, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "resend-verification", 3, 3600);
  await assertCsrf(req);
  const user = await requireUser({ requireVerified: false });

  // Invalidate previous un-used verify tokens.
  await prisma.verificationToken.deleteMany({
    where: { userId: user.id, purpose: "EMAIL_VERIFY", usedAt: null },
  });
  const token = randomToken(24);
  await prisma.verificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      purpose: "EMAIL_VERIFY",
      expiresAt: new Date(Date.now() + 24 * 3600_000),
    },
  });
  const link = `${getEnv().APP_URL}/verify-email?token=${token}`;
  const mail = await sendEmail(user.email, "Verify your TradeMind AI account", verificationEmail(user.name, link));
  return jsonOk({ ok: true, demo: !mail.delivered, verifyUrl: mail.delivered ? undefined : link });
});

export { POST };
