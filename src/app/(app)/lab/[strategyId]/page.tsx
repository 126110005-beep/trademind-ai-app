import { Suspense } from "react";
import { StrategyLabView } from "@/components/shell/strategy-lab";

export default async function StrategyLabPage({ params }: { params: Promise<{ strategyId: string }> }) {
  const { strategyId } = await params;
  return (
    <Suspense>
      <StrategyLabView strategyId={strategyId} />
    </Suspense>
  );
}
