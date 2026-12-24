import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DELETE /api/watchlists/[id] — ownership check enforced. */
const DELETE = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const list = await orm.Watchlist.where({ id }).first();
  if (!list || list.userId !== user.id) {
    throw new ApiError(404, "NOT_FOUND", "Watchlist not found");
  }
  await ((await orm.Watchlist.where({ id }).deleteFirst()) ?? notFound("Watchlist"));
  await audit({ userId: user.id, category: "WATCHLIST", action: "WATCHLIST.DELETE", target: id });
  return jsonOk({ ok: true });
});

export { DELETE };
