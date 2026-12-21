import { Suspense } from "react";
import { BacktestCompareView } from "@/components/shell/backtest-compare";

export default async function BacktestComparePage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const sp = await searchParams;
  const ids = (sp.ids ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
  return (
    <Suspense>
      <BacktestCompareView ids={ids} />
    </Suspense>
  );
}
