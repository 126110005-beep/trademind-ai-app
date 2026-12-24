import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { ApiError, assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const run = await orm.BacktestRun.where({ id }).first();
  if (!run || run.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Backtest not found");
  return jsonOk({
    run: {
      id: run.id,
      label: run.label,
      strategyId: run.strategyId,
      createdAt: run.createdAt,
      shared: run.isPublic,
      slug: run.publicSlug,
      description: run.description,
      result: JSON.parse(run.resultsJson),
      warnings: JSON.parse(run.warningsJson),
    },
  });
});

const DELETE = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const run = await orm.BacktestRun.where({ id }).first();
  if (!run || run.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Backtest not found");
  await ((await orm.BacktestRun.where({ id }).deleteFirst()) ?? notFound("BacktestRun"));
  return jsonOk({ ok: true });
});

export { GET, DELETE };
