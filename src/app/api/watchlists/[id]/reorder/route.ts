import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { reorderSchema } from "@/lib/validation";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const list = await prisma.watchlist.findUnique({ where: { id } });
  if (!list || list.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Watchlist not found");
  const { order } = await parseBody(req, reorderSchema);
  await prisma.$transaction(
    order.map((itemId, idx) =>
      prisma.watchlistItem.updateMany({
        where: { id: itemId, watchlistId: id },
        data: { position: idx },
      })
    )
  );
  return jsonOk({ ok: true });
});

export { POST };
