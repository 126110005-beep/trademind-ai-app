import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { savedStrategyPatchSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";
import { serializeSavedStrategy, strategyFromSaved } from "@/lib/strategies/auto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const saved = await orm.SavedStrategy.where({ id }).first();
  if (!saved || saved.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Saved strategy not found");

  const body = await parseBody(req, savedStrategyPatchSchema);
  const data: { name?: string; autoPaper?: boolean; lastAutoBar?: string } = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.autoPaper !== undefined) {
    if (body.autoPaper) {
      if (!saved.symbol) throw new ApiError(422, "SYMBOL_REQUIRED", "Set a symbol before turning on auto paper trading");
      if (!strategyFromSaved(saved)) throw new ApiError(422, "INVALID_STRATEGY", "This saved strategy cannot be evaluated");
      data.autoPaper = true;
      data.lastAutoBar = ""; // re-enabling evaluates the latest completed bar again
    } else {
      data.autoPaper = false;
    }
  }
  const updated = await ((await orm.SavedStrategy.where({ id }).updateFirst(data)) ?? notFound("SavedStrategy"));
  await audit({
    userId: user.id,
    category: "STRATEGY",
    action: body.autoPaper === undefined ? "STRATEGY.UPDATE" : body.autoPaper ? "STRATEGY.AUTO_ON" : "STRATEGY.AUTO_OFF",
    target: saved.id,
    detail: { symbol: saved.symbol },
  });
  return jsonOk({ strategy: serializeSavedStrategy(updated) });
});

const DELETE = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const saved = await orm.SavedStrategy.where({ id }).first();
  if (!saved || saved.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Saved strategy not found");
  await ((await orm.SavedStrategy.where({ id }).deleteFirst()) ?? notFound("SavedStrategy"));
  await audit({ userId: user.id, category: "STRATEGY", action: "STRATEGY.DELETE", target: saved.id, detail: { symbol: saved.symbol } });
  return jsonOk({ ok: true });
});

export { PATCH, DELETE };
