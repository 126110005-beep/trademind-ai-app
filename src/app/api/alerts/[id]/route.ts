import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DELETE = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const alert = await orm.Alert.where({ id }).first();
  if (!alert || alert.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Alert not found");
  await ((await orm.Alert.where({ id }).updateFirst({ status: "CANCELLED" })) ?? notFound("Alert"));
  await audit({ userId: user.id, category: "ALERT", action: "ALERT.CANCEL", target: id });
  return jsonOk({ ok: true });
});

export { DELETE };
