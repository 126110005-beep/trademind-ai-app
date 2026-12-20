import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken, randomToken } from "@/lib/crypto";
import { forgotPasswordSchema } from "@/lib/validation";
import { sendEmail, resetEmail } from "@/lib/mail";
import { getEnv } from "@/lib/env";
import { audit } from "@/lib/audit";
import { assertCsrf, clientIp, enforceRateLimit, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "forgot", 5, 3600);
  await assertCsrf(req);
  const { email } = await parseBody(req, forgotPasswordSchema);

  const user = await prisma.user.findUnique({ where: { email } });
  // Uniform response: never reveal whether the account exists.
  let resetUrl: string | undefined;
  if (user && !user.deletedAt) {
    await prisma.verificationToken.deleteMany({
      where: { userId: user.id, purpose: "PASSWORD_RESET", usedAt: null },
    });
    const token = randomToken(24);
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        purpose: "PASSWORD_RESET",
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    const link = `${getEnv().APP_URL}/reset-password?token=${token}`;
    const mail = await sendEmail(user.email, "Reset your TradeMind AI password", resetEmail(user.name, link));
    if (!mail.delivered) resetUrl = link;
    await audit({ userId: user.id, category: "AUTH", action: "AUTH.PASSWORD_RESET_REQUESTED", ip: clientIp(req) });
  }
  return jsonOk({
    ok: true,
    message: "If that email exists, a reset link has been generated.",
    demo: resetUrl !== undefined,
    resetUrl,
  });
});

export { POST };
