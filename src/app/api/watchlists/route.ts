import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { watchlistCreateSchema } from "@/lib/validation";
import { getQuotes } from "@/lib/market/data";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: user's watchlists with live (demo) quotes. Ownership enforced by userId. */
const GET = handler(async () => {
  const user = await requireUser();
  const lists = (await orm.Watchlist.where({ userId: user.id })
    .orderBy((m) => m.position.asc())
    .include("items")
    .all()).map((l) => ({ ...l, items: [...l.items].sort((a, b) => a.position - b.position) }));
  const symbols = [...new Set(lists.flatMap((l) => l.items.map((i) => i.symbol)))];
  const quotes = await getQuotes(symbols);
  const qMap = new Map(quotes.map((q) => [q.symbol, q]));
  return jsonOk({
    watchlists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      position: l.position,
      items: l.items.map((i) => ({
        id: i.id,
        symbol: i.symbol,
        position: i.position,
        quote: qMap.get(i.symbol) ?? null,
      })),
    })),
    asOf: new Date().toISOString(),
  });
});

/** POST: create a watchlist. */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const body = await parseBody(req, watchlistCreateSchema);
  const count = await (await orm.Watchlist.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n;
  const list = await orm.Watchlist.create({ userId: user.id, name: body.name, position: count });
  await audit({ userId: user.id, category: "WATCHLIST", action: "WATCHLIST.CREATE", target: list.id });
  return jsonOk({ watchlist: { id: list.id, name: list.name, items: [] } }, { status: 201 });
});

export { GET, POST };
