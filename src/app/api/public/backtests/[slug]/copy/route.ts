import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, enforceRateLimit, handler, jsonOk, requireUser } from "@/lib/http";
import type { BacktestResult } from "@/lib/engine/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SAVED = 50;

/** Copies a shared strategy into the signed-in user's Strategy Lab. */
const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  await enforceRateLimit(req, "strategy-copy", 10, 600);
  const user = await requireUser();
  const { slug } = await ctx.params;
  const run = await orm.BacktestRun.where({ publicSlug: slug, isPublic: true }).select("label", "strategyId", "resultsJson").first();
  if (!run) throw new ApiError(404, "NOT_FOUND", "Shared strategy not found");

  const count = await (await orm.SavedStrategy.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n;
  if (count >= MAX_SAVED) {
    throw new ApiError(422, "SAVED_LIMIT", `You can keep up to ${MAX_SAVED} saved strategies. Delete one first.`);
  }

  const result = JSON.parse(run.resultsJson) as BacktestResult;
  const isCustom = result.strategyId === "custom" || run.strategyId === "custom";
  const saved = await orm.SavedStrategy.create({
      userId: user.id,
      name: `${run.label} (copy)`.slice(0, 80),
      strategyId: isCustom ? "custom" : run.strategyId,
      symbol: result.symbol,
      paramsJson: JSON.stringify({
        params: result.params ?? {},
        ...(result.config ? { config: result.config } : {}),
        ...(result.rules ? { customRules: result.rules } : {}),
      }),
      rulesJson: isCustom && result.rules ? JSON.stringify(result.rules) : "",
      autoPaper: false,
    });
  await audit({
    userId: user.id,
    category: "STRATEGY",
    action: "STRATEGY.IMPORT",
    target: saved.id,
    detail: { slug, strategyId: saved.strategyId, symbol: saved.symbol },
  });
  return jsonOk({ id: saved.id, strategyId: saved.strategyId, symbol: saved.symbol }, { status: 201 });
});

export { POST };
