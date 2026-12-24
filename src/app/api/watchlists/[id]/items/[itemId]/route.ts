import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DELETE = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id, itemId } = await ctx.params;
  const list = await orm.Watchlist.where({ id }).first();
  if (!list || list.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Watchlist not found");
  const item = await orm.WatchlistItem.where({ id: itemId }).first();
  if (!item || item.watchlistId !== id) throw new ApiError(404, "NOT_FOUND", "Item not found");
  await ((await orm.WatchlistItem.where({ id: itemId }).deleteFirst()) ?? notFound("WatchlistItem"));
  await audit({ userId: user.id, category: "WATCHLIST", action: "WATCHLIST.REMOVE_ITEM", target: id, detail: { symbol: item.symbol } });
  return jsonOk({ ok: true });
});

export { DELETE };
