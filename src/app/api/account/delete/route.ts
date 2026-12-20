import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { destroyAllSessions, getSessionUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, parseBody } from "@/lib/http";
// (parseBody imported from http)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  confirm: z.literal("DELETE"),
});

/**
 * POST /api/account/delete — soft-delete (anonymise) the account.
 * Requires the account's own credentials and a literal "DELETE" confirmation.
 * All sessions are revoked immediately; personal identifiers are removed.
 */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const body = await parseBody(req, schema);
  const sessionUser = await getSessionUser();
  if (!sessionUser) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  if (user.email !== body.email) throw new ApiError(422, "EMAIL_MISMATCH", "Email does not match the signed-in account");
  const ok = await verifyPassword(body.password, user.passwordHash);
  if (!ok) throw new ApiError(422, "BAD_PASSWORD", "Incorrect password");

  await prisma.user.update({
    where: { id: user.id },
    data: {
      deletedAt: new Date(),
      email: `deleted-${user.id}@invalid.local`,
      name: "Deleted user",
    },
  });
  await destroyAllSessions(user.id);
  await audit({ userId: user.id, category: "ACCOUNT", action: "ACCOUNT.DELETED" });
  return jsonOk({ ok: true });
});

export { POST };
