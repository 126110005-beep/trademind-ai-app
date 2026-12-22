"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, GitCompareArrows } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtINR, fmtNum, fmtDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EquityCompareChart } from "@/components/charts/results-charts";
import type { BacktestMetrics, BacktestResult } from "@/lib/engine/types";

interface RunResp {
  run: { id: string; label: string; strategyId: string; createdAt: string; result: BacktestResult };
}

const pct = (v: number | undefined, d = 1) => `${(v ?? 0).toFixed(d)}%`;

interface Row {
  label: string;
  value: (r: BacktestResult) => string;
  hint?: string;
}

const ROWS: Row[] = [
  { label: "Strategy", value: (r) => (r.strategyId === "custom" ? "Custom rules" : r.strategyId.replace(/_/g, " ")) },
  { label: "Symbol", value: (r) => r.symbol },
  { label: "Period", value: (r) => `${fmtDate(r.dataInfo.from)} → ${fmtDate(r.dataInfo.to)}` },
  { label: "CAGR", value: (r) => pct(r.metrics.cagrPct, 2), hint: "higher is better" },
  { label: "Total return", value: (r) => pct(r.metrics.totalReturnPct, 2) },
  { label: "Max drawdown", value: (r) => pct(r.metrics.maxDrawdownPct, 2), hint: "lower is better" },
  { label: "Sharpe", value: (r) => fmtNum(r.metrics.sharpe) },
  { label: "Sortino", value: (r) => fmtNum(r.metrics.sortino) },
  { label: "Calmar", value: (r) => fmtNum(r.metrics.calmar ?? 0) },
  { label: "Win rate", value: (r) => pct(r.metrics.winRatePct) },
  { label: "Profit factor", value: (r) => fmtNum(r.metrics.profitFactor) },
  { label: "Expectancy / trade", value: (r) => fmtINR(r.metrics.expectancy ?? 0, true) },
  { label: "Avg win / Avg loss", value: (r) => `${fmtINR(r.metrics.avgWin ?? 0, true)} / ${fmtINR(r.metrics.avgLoss ?? 0, true)}` },
  { label: "Max losing streak", value: (r) => String(r.metrics.maxConsecutiveLosses ?? 0) },
  { label: "Trades", value: (r) => String(r.metrics.totalTrades) },
  { label: "Exposure", value: (r) => pct(r.metrics.exposurePct) },
  { label: "Benchmark CAGR", value: (r) => pct(r.metrics.benchmarkCagrPct, 2) },
  { label: "Alpha", value: (r) => pct(r.metrics.alphaPct, 2) },
  { label: "Total charges", value: (r) => fmtINR(r.metrics.totalCharges) },
  { label: "Final equity", value: (r) => fmtINR(r.metrics.finalEquity) },
];

function bestIds(runs: { run: { id: string; result: BacktestResult } }[], key: keyof BacktestMetrics, higherBetter: boolean) {
  if (runs.length < 2) return new Set<string>();
  const scored = runs.map((r) => ({ id: r.run.id, v: Number((r.run.result.metrics[key] as number | undefined) ?? 0) }));
  const best = higherBetter ? Math.max(...scored.map((s) => s.v)) : Math.min(...scored.map((s) => s.v));
  return new Set(scored.filter((s) => s.v === best).map((s) => s.id));
}

export function BacktestCompareView({ ids }: { ids: string[] }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["backtest-compare", ids.join(",")],
    queryFn: () => Promise.all(ids.map((id) => api<RunResp>(`/api/backtests/${id}`))),
    enabled: ids.length > 0,
  });

  if (ids.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="font-medium">Choose two or more backtests to compare.</p>
        <Link href="/backtests" className="text-sm text-primary hover:underline">← Back to backtests</Link>
      </div>
    );
  }

  const runs = data ?? [];
  const bestCagr = bestIds(runs, "cagrPct", true);
  const bestDd = bestIds(runs, "maxDrawdownPct", false);
  const bestSharpe = bestIds(runs, "sharpe", true);

  const highlight = (row: Row, runId: string) => {
    if (row.label === "CAGR" && bestCagr.has(runId)) return "text-success font-semibold";
    if (row.label === "Max drawdown" && bestDd.has(runId)) return "text-success font-semibold";
    if (row.label === "Sharpe" && bestSharpe.has(runId)) return "text-success font-semibold";
    return "";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/backtests"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4" aria-hidden /> Backtests</Button></Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><GitCompareArrows className="h-6 w-6 text-primary" aria-hidden /> Compare backtests</h1>
        <Badge variant="secondary">{ids.length} runs side by side</Badge>
      </div>

      {isLoading ? (
        <Skeleton className="h-[520px] w-full" />
      ) : isError ? (
        <ErrorState title="Selected backtests couldn’t load" description="Your saved runs are unchanged. Retry the comparison." action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} />
      ) : runs.length === 0 ? (
        <ErrorState title="No selected runs are available" description="Return to Backtests and choose runs that still exist." action={<Link href="/backtests"><Button variant="outline">Back to backtests</Button></Link>} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Equity curves (each indexed to 100 at its first bar)</CardTitle>
              <p className="text-xs text-muted-foreground">Different symbols and date ranges share the same axis, so compare shape and drawdown — not just the final number.</p>
            </CardHeader>
            <CardContent>
              <EquityCompareChart series={runs.map(({ run }) => ({ id: run.id, label: run.label, points: run.result.equityCurve }))} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Metrics side by side</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[170px]">Metric</TableHead>
                    {runs.map(({ run }) => (
                      <TableHead key={run.id} className="min-w-[180px]">
                        <Link href={`/backtests/${run.id}`} className="font-semibold text-foreground hover:text-primary">{run.label}</Link>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ROWS.map((row) => (
                    <TableRow key={row.label}>
                      <TableCell className="text-muted-foreground">
                        {row.label}
                        {row.hint && <span className="block text-[10px]">{row.hint}</span>}
                      </TableCell>
                      {runs.map(({ run }) => (
                        <TableCell key={run.id} className={`tabular ${highlight(row, run.id)}`}>
                          {row.value(run.result)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">
            Green highlights show the best value in each of CAGR, max drawdown (lowest) and Sharpe. Past simulated
            performance does not predict future returns.
          </p>
        </>
      )}
    </div>
  );
}
