import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { backtestShareSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function newSlug(strategyId: string, symbol: string): string {
  const base = `${strategyId}-${symbol}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = randomToken(12).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6).padEnd(6, "0");
  return `${base || "strategy"}-${suffix}`;
}

/** Toggles public sharing of a backtest run. */
const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { id } = await ctx.params;
  const run = await orm.BacktestRun.where({ id }).first();
  if (!run || run.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Backtest not found");
  const body = await parseBody(req, backtestShareSchema);

  if (!body.shared) {
    await ((await orm.BacktestRun.where({ id }).updateFirst({ isPublic: false })) ?? notFound("BacktestRun"));
    await audit({ userId: user.id, category: "BACKTEST", action: "BACKTEST.UNSHARED", target: run.id });
    return jsonOk({ shared: false, slug: null, url: null });
  }

  let slug = run.publicSlug;
  if (!slug) {
    const parsed = JSON.parse(run.resultsJson) as { symbol?: string };
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = newSlug(run.strategyId, parsed.symbol ?? "strategy");
      const exists = await orm.BacktestRun.where({ publicSlug: candidate }).select("id").first();
      if (!exists) {
        slug = candidate;
        break;
      }
    }
    if (!slug) throw new ApiError(500, "SLUG_FAILED", "Could not create a share link. Try again.");
  }
  const updated = await ((await orm.BacktestRun.where({ id }).updateFirst({
      isPublic: true,
      publicSlug: slug,
      ...(body.description !== undefined ? { description: body.description } : {}),
    })) ?? notFound("BacktestRun"));
  await audit({ userId: user.id, category: "BACKTEST", action: "BACKTEST.SHARED", target: run.id, detail: { slug } });
  return jsonOk({ shared: true, slug: updated.publicSlug, url: `/strategies/${updated.publicSlug}`, description: updated.description });
});

export { POST };
