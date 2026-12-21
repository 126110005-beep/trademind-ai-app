import { BacktestReportView } from "@/components/shell/backtest-report";

export default async function BacktestReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BacktestReportView runId={id} />;
}
