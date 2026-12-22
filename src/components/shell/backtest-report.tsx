"use client";

import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtINR, fmtNum, fmtDate, fmtDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EquityChart, MonthlyHeatmap } from "@/components/charts/results-charts";
import type { BacktestResult } from "@/lib/engine/types";

interface ReportResp {
  run: { id: string; label: string; strategyId: string; createdAt: string; result: BacktestResult };
}

const pct = (v: number, d = 2) => `${v.toFixed(d)}%`;

/** Print-friendly backtest tearsheet. "Print / Save as PDF" uses the browser print dialog. */
export function BacktestReportView({ runId }: { runId: string }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["backtest", runId],
    queryFn: () => api<ReportResp>(`/api/backtests/${runId}`),
  });
  const autoPrinted = useRef(false);

  useEffect(() => {
    if (!data || autoPrinted.current) return;
    autoPrinted.current = true;
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, [data]);

  if (isLoading) return <Skeleton className="h-[720px] w-full" />;
  if (error || !data) return <ErrorState title="Backtest report couldn’t load" description="The report is unchanged. Retry to load it." action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} />;

  const r = data.run.result;
  const m = r.metrics;
  const summary: [string, string][] = [
    ["Total return", pct(m.totalReturnPct)],
    ["CAGR", pct(m.cagrPct)],
    ["Benchmark CAGR (NIFTY 50)", pct(m.benchmarkCagrPct)],
    ["Alpha", `${pct(m.alphaPct)} (percentage points)`],
    ["Max drawdown", pct(m.maxDrawdownPct)],
    ["Sharpe ratio", fmtNum(m.sharpe)],
    ["Sortino ratio", fmtNum(m.sortino)],
    ["Calmar ratio", fmtNum(m.calmar ?? 0)],
    ["Volatility (annualised)", pct(m.volatilityAnnPct)],
    ["Win rate", pct(m.winRatePct, 1)],
    ["Profit factor", fmtNum(m.profitFactor)],
    ["Trades", String(m.totalTrades)],
    ["Expectancy per trade", fmtINR(m.expectancy ?? 0, true)],
    ["Average win", fmtINR(m.avgWin ?? 0, true)],
    ["Average loss", fmtINR(m.avgLoss ?? 0, true)],
    ["Payoff ratio", fmtNum(m.payoffRatio ?? 0)],
    ["Max consecutive losses", String(m.maxConsecutiveLosses ?? 0)],
    ["Average holding days", fmtNum(m.avgHoldingDays, 1)],
    ["Exposure", pct(m.exposurePct, 1)],
    ["Turnover", `${m.turnoverX.toFixed(1)}x`],
    ["Total charges", fmtINR(m.totalCharges)],
    ["Final equity", fmtINR(m.finalEquity)],
    ["Initial capital", fmtINR(r.config.initialCapital)],
    ["Best / worst month", `${pct(m.bestMonthPct, 1)} / ${pct(m.worstMonthPct, 1)}`],
  ];

  return (
    <div className="print-report mx-auto max-w-4xl space-y-5">
      <div className="no-print flex items-center justify-between gap-3">
        <Button variant="outline" size="sm" onClick={() => window.history.back()}>← Back</Button>
        <Button size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" aria-hidden /> Print / Save as PDF</Button>
      </div>

      <div className="border-b pb-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">TradeMind AI · Backtest tearsheet</p>
        <h1 className="mt-1 text-2xl font-bold">{data.run.label}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {r.strategyId === "custom" ? "Custom strategy" : r.strategyId.replace(/_/g, " ")} · {r.symbol} · generated {fmtDateTime(r.generatedAt)}
        </p>
        <p className="text-xs text-muted-foreground">
          Data: {r.dataInfo.source} · {fmtDate(r.dataInfo.from)} → {fmtDate(r.dataInfo.to)} · {r.dataInfo.bars} daily bars ·
          charges include slippage {r.config.slippagePct}% and product {r.config.product}
        </p>
      </div>

      {r.warnings.length > 0 && (
        <Card className="border-warning/40 print-break-avoid">
          <CardHeader className="pb-2"><CardTitle className="text-sm text-warning">Read before trusting these numbers</CardTitle></CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-4 text-xs text-warning/90">
              {r.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card className="print-break-avoid">
        <CardHeader><CardTitle className="text-base">Performance summary</CardTitle></CardHeader>
        <CardContent>
          <div className="grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
            {summary.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b pb-1">
                <span className="text-muted-foreground">{k}</span>
                <span className="text-right font-medium tabular">{v}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="print-break-avoid">
        <CardHeader><CardTitle className="text-base">Equity curve vs NIFTY 50 buy &amp; hold</CardTitle></CardHeader>
        <CardContent>
          <EquityChart points={r.equityCurve} />
        </CardContent>
      </Card>

      <Card className="print-break-avoid">
        <CardHeader><CardTitle className="text-base">Monthly returns (%)</CardTitle></CardHeader>
        <CardContent>
          <MonthlyHeatmap monthly={r.monthlyReturns} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Trades ({r.trades.length})</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Entry</TableHead>
                <TableHead>Exit</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Entry → Exit</TableHead>
                <TableHead className="text-right">Net P&amp;L</TableHead>
                <TableHead className="text-right">Return</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.trades.slice().reverse().slice(0, 150).map((t, i) => (
                <TableRow key={i}>
                  <TableCell className="text-xs">{fmtDate(t.entryTs)}</TableCell>
                  <TableCell className="text-xs">{fmtDate(t.exitTs)}</TableCell>
                  <TableCell className="text-right tabular">{t.qty}</TableCell>
                  <TableCell className="text-right tabular text-xs">{t.entryPrice.toFixed(2)} → {t.exitPrice.toFixed(2)}</TableCell>
                  <TableCell className="text-right tabular">{fmtINR(t.netPnl, true)}</TableCell>
                  <TableCell className="text-right tabular">{pct(t.returnPct, 1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Disclaimer: these results come from a historical simulation with assumed costs and slippage. Backtests do not
        predict future returns. Survivorship bias may make results look better than reality. TradeMind AI is a research
        tool and does not give investment advice. Market investments involve risk.
      </p>
    </div>
  );
}
