import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken, randomToken } from "@/lib/crypto";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { signupSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { sendEmail, verificationEmail } from "@/lib/mail";
import { getEnv } from "@/lib/env";
import { ensureUserDefaults } from "@/lib/orders/service";
import {
  ApiError,
  assertCsrf,
  clientIp,
  enforceRateLimit,
  handler,
  jsonOk,
  parseBody,
} from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "signup", 5, 3600);
  await assertCsrf(req);
  const body = await parseBody(req, signupSchema);
  const env = getEnv();

  const existing = await prisma.user.findUnique({ where: { email: body.email } });
  if (existing) {
    throw new ApiError(409, "EMAIL_EXISTS", "An account with this email already exists. Try signing in.");
  }

  const user = await prisma.user.create({
    data: {
      email: body.email,
      passwordHash: await hashPassword(body.password),
      name: body.name,
    },
  });

  await ensureUserDefaults(user.id);

  const token = randomToken(24);
  await prisma.verificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      purpose: "EMAIL_VERIFY",
      expiresAt: new Date(Date.now() + 24 * 3600_000),
    },
  });
  const link = `${env.APP_URL}/verify-email?token=${token}`;
  const mail = await sendEmail(user.email, "Verify your TradeMind AI account", verificationEmail(user.name, link));
  await audit({ userId: user.id, category: "AUTH", action: "AUTH.SIGNUP", detail: { channel: mail.channel }, ip: clientIp(req) });

  await createSession(user.id, {
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent") ?? "",
  });

  return jsonOk({
    ok: true,
    user: { id: user.id, email: user.email, name: user.name, emailVerified: false },
    demo: !mail.delivered,
    verifyUrl: mail.delivered ? undefined : link,
  });
});

export { POST };
