import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { profileSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUT = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const body = await parseBody(req, profileSchema);
  await prisma.user.update({ where: { id: user.id }, data: { name: body.name } });
  await audit({ userId: user.id, category: "ACCOUNT", action: "ACCOUNT.PROFILE_UPDATED" });
  return jsonOk({ ok: true, name: body.name });
});

export { PUT };
