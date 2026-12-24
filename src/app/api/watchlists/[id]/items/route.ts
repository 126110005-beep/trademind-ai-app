import { NextRequest } from "next/server";
import { isUniqueViolation, orm } from "@/lib/prisma";
import { watchlistItemAddSchema } from "@/lib/validation";
import { getInstrument } from "@/lib/market/data";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const list = await orm.Watchlist.where({ id }).first();
  if (!list || list.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Watchlist not found");

  const body = await parseBody(req, watchlistItemAddSchema);
  const inst = await getInstrument(body.symbol);
  if (!inst) throw new ApiError(400, "UNKNOWN_SYMBOL", `Unknown instrument ${body.symbol}`);

  const existing = await orm.WatchlistItem.where({ watchlistId: id, symbol: body.symbol }).first();
  if (existing) throw new ApiError(409, "ALREADY_EXISTS", `${body.symbol} is already in this watchlist`);
  const count = await (await orm.WatchlistItem.where({ watchlistId: id }).aggregate((a) => ({ n: a.count() }))).n;
  let item: Awaited<ReturnType<typeof orm.WatchlistItem.create>> | null;
  try {
    item = await orm.WatchlistItem.create({ watchlistId: id, symbol: body.symbol, position: count });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    item = null; // another request added the same symbol first
  }
  if (!item) throw new ApiError(409, "ALREADY_EXISTS", `${body.symbol} is already in this watchlist`);
  await audit({ userId: user.id, category: "WATCHLIST", action: "WATCHLIST.ADD_ITEM", target: id, detail: { symbol: body.symbol } });
  return jsonOk({ item: { id: item.id, symbol: item.symbol, position: item.position } }, { status: 201 });
});

export { POST };
