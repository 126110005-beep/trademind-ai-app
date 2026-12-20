import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { loginSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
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
  enforceRateLimit(req, "login", 10, 300);
  await assertCsrf(req);
  const body = await parseBody(req, loginSchema);
  const ip = clientIp(req);

  const user = await prisma.user.findUnique({ where: { email: body.email } });
  const ok =
    user && !user.deletedAt && (await verifyPassword(body.password, user.passwordHash));
  if (!user || !ok) {
    await audit({ category: "AUTH", action: "AUTH.LOGIN_FAILED", target: body.email.slice(0, 3) + "***", ip });
    throw new ApiError(401, "BAD_CREDENTIALS", "Incorrect email or password");
  }

  await createSession(user.id, { ip, userAgent: req.headers.get("user-agent") ?? "" });
  await audit({ userId: user.id, category: "AUTH", action: "AUTH.LOGIN", ip });

  return jsonOk({
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      riskAcknowledged: !!user.riskAcknowledgedAt,
    },
  });
});

export { POST };
