import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  await prisma.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  return jsonOk({ ok: true });
});

export { POST };
