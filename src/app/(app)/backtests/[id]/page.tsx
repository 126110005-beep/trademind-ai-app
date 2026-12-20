import { BacktestResultView } from "@/components/shell/backtest-result";

export default async function BacktestResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BacktestResultView runId={id} />;
}
