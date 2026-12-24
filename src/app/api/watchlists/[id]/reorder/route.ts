import { NextRequest } from "next/server";
import { db, orm } from "@/lib/prisma";
import { reorderSchema } from "@/lib/validation";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const list = await orm.Watchlist.where({ id }).first();
  if (!list || list.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Watchlist not found");
  const { order } = await parseBody(req, reorderSchema);
  await db.transaction(async (tx) => {
    const o = tx.orm.public;
    for (const [idx, itemId] of order.entries()) {
      await o.WatchlistItem.where({ id: itemId, watchlistId: id }).updateAll({ position: idx });
    }
  });
  return jsonOk({ ok: true });
});

export { POST };
