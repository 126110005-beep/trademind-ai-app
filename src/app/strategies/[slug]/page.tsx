import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { PublicStrategyView } from "@/components/shell/public-strategy-view";
import type { BacktestResult } from "@/lib/engine/types";

export const dynamic = "force-dynamic";

export default async function SharedStrategyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{4,80}$/.test(slug)) notFound();
  const run = await prisma.backtestRun.findFirst({
    where: { publicSlug: slug, isPublic: true },
    select: { label: true, description: true, strategyId: true, createdAt: true, resultsJson: true, warningsJson: true },
  });
  if (!run) notFound();

  let result: BacktestResult;
  let warnings: string[];
  try {
    result = JSON.parse(run.resultsJson) as BacktestResult;
    warnings = JSON.parse(run.warningsJson) as string[];
  } catch {
    notFound();
  }

  return (
    <PublicStrategyView
      slug={slug}
      label={run.label}
      description={run.description}
      createdAt={run.createdAt.toISOString()}
      strategyId={run.strategyId}
      result={result}
      warnings={warnings}
    />
  );
}
