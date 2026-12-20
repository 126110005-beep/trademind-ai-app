import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { changePasswordSchema } from "@/lib/validation";
import { destroyAllSessions, createSession } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, clientIp, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const sessionUser = await requireUser();
  const body = await parseBody(req, changePasswordSchema);
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  const ok = await verifyPassword(body.currentPassword, user.passwordHash);
  if (!ok) throw new ApiError(422, "BAD_PASSWORD", "Current password is incorrect");

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(body.newPassword) },
  });
  // Rotate sessions: old cookies become invalid.
  await destroyAllSessions(user.id);
  await createSession(user.id, { ip: clientIp(req), userAgent: req.headers.get("user-agent") ?? "" });
  await audit({ userId: user.id, category: "ACCOUNT", action: "ACCOUNT.PASSWORD_CHANGED" });
  return jsonOk({ ok: true });
});

export { POST };
