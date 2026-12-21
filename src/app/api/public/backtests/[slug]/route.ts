import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SLUG_RE = /^[a-z0-9-]{4,80}$/;

/** Public, read-only view of a shared backtest. Never exposes the owner. */
const GET = handler(async (_req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const { slug } = await ctx.params;
  if (!SLUG_RE.test(slug)) throw new ApiError(404, "NOT_FOUND", "Shared strategy not found");
  const run = await prisma.backtestRun.findFirst({
    where: { publicSlug: slug, isPublic: true },
    select: { label: true, description: true, strategyId: true, createdAt: true, resultsJson: true, warningsJson: true },
  });
  if (!run) throw new ApiError(404, "NOT_FOUND", "Shared strategy not found");
  return jsonOk({
    strategy: {
      slug,
      label: run.label,
      description: run.description,
      strategyId: run.strategyId,
      createdAt: run.createdAt,
      result: JSON.parse(run.resultsJson),
      warnings: JSON.parse(run.warningsJson),
    },
  });
});

export { GET };
