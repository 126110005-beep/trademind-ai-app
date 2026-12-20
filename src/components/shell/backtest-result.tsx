"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, FileDown } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { fmtINR, fmtNum, fmtDate, fmtDateTime } from "@/lib/utils";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EquityChart, DrawdownChart, MonthlyHeatmap, SensitivityHeatmap } from "@/components/charts/results-charts";
import type { BacktestResult, Trade } from "@/lib/engine/types";

/** Percent formatter for values already expressed in percent. */
const pct = (v: number, d = 1) => `${v >= 0 ? "" : ""}${v.toFixed(d)}%`;

function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function BacktestResultView({ runId }: { runId: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["backtest", runId],
    queryFn: () => api<{ run: { id: string; label: string; strategyId: string; createdAt: string; result: BacktestResult } }>(`/api/backtests/${runId}`),
  });

  if (isLoading) return <Skeleton className="h-[720px] w-full" />;
  if (error || !data) {
    return (
      <div className="py-12 text-center">
        <p className="font-medium">Backtest not found</p>
        <Link href="/backtests" className="text-sm text-primary hover:underline">← All backtests</Link>
      </div>
    );
  }

  const r = data.run.result;
  const m = r.metrics;

  const exportTrades = () => {
    downloadCsv(`trademind-trades-${runId.slice(0, 8)}.csv`, r.trades as unknown as Record<string, unknown>[]);
    toast.success("Trade CSV downloaded");
  };
  const exportReport = () => {
    const lines = [
      `TradeMind AI — Backtest report`,
      `Run: ${data.run.label}`,
      `Strategy: ${r.strategyId} · Symbol: ${r.symbol}`,
      `Params: ${JSON.stringify(r.params)}`,
      `Data: ${r.dataInfo.from} → ${r.dataInfo.to} (${r.dataInfo.bars} bars, source ${r.dataInfo.source})`,
      ``,
      `CAGR: ${m.cagrPct.toFixed(2)}% | Max DD: ${m.maxDrawdownPct.toFixed(2)}% | Sharpe: ${m.sharpe.toFixed(2)} | Sortino: ${m.sortino.toFixed(2)}`,
      `Win rate: ${m.winRatePct.toFixed(1)}% | Trades: ${m.totalTrades} | Turnover: ${m.turnoverX.toFixed(1)}x | Exposure: ${m.exposurePct.toFixed(1)}%`,
      `Benchmark (NIFTY 50) CAGR: ${m.benchmarkCagrPct.toFixed(2)}% | Alpha: ${m.alphaPct.toFixed(2)}pp`,
      `Total charges: ${fmtINR(m.totalCharges)}`,
      ``,
      `Warnings:`,
      ...r.warnings.map((w) => `- ${w}`),
      ``,
      `DISCLAIMER: simulated/historical data; not advice; past performance does not predict future results.`,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trademind-report-${runId.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Report downloaded");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => window.history.back()}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back
        </Button>
        <h1 className="text-2xl font-bold">{data.run.label}</h1>
        <Badge variant="demo">{r.dataInfo.source}</Badge>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={exportTrades}><FileDown className="h-4 w-4" aria-hidden /> Trades CSV</Button>
          <Button variant="outline" size="sm" onClick={exportReport}><FileDown className="h-4 w-4" aria-hidden /> Report</Button>
        </div>
      </div>

      {/* Warnings — as prominent as performance */}
      {r.warnings.length > 0 && (
        <Card className="border-warning/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-warning">
              <AlertTriangle className="h-4 w-4" aria-hidden /> Read before trusting these numbers ({r.warnings.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-4 text-sm text-warning/90">
              {r.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Metric grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <Metric label="CAGR" value={pct(m.cagrPct)} sub={`vs NIFTY ${pct(m.benchmarkCagrPct)}`} />
        <Metric label="Max drawdown" value={pct(m.maxDrawdownPct)} sub={`NIFTY ${pct(m.benchmarkMaxDdPct)}`} tone={m.maxDrawdownPct > 25 ? "bad" : undefined} />
        <Metric label="Sharpe" value={fmtNum(m.sharpe)} sub={`Sortino ${fmtNum(m.sortino)}`} tone={m.sharpe < 0.5 ? "bad" : undefined} />
        <Metric label="Win rate" value={pct(m.winRatePct)} sub={`${m.totalTrades} trades`} />
        <Metric label="Exposure" value={pct(m.exposurePct)} sub={`Turnover ${m.turnoverX.toFixed(1)}x`} />
        <Metric label="Volatility (ann.)" value={pct(m.volatilityAnnPct)} sub={`Alpha ${pct(m.alphaPct)}`} />
        <Metric label="Final equity" value={fmtINR(m.finalEquity)} sub={`from ${fmtINR(r.config.initialCapital)}`} />
        <Metric label="Total charges" value={fmtINR(m.totalCharges)} sub={`slippage ${r.config.slippagePct}%`} />
        <Metric label="Profit factor" value={fmtNum(m.profitFactor)} sub={`Avg hold ${m.avgHoldingDays.toFixed(0)}d`} />
        <Metric label="Best month" value={pct(m.bestMonthPct)} tone="up" />
        <Metric label="Worst month" value={pct(m.worstMonthPct)} tone={m.worstMonthPct < -10 ? "bad" : undefined} />
        <Metric label="Generated" value={fmtDateTime(r.generatedAt)} sub={`${r.dataInfo.bars} bars`} />
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Equity curve vs NIFTY 50 buy & hold</CardTitle></CardHeader>
          <CardContent>
            <EquityChart points={r.equityCurve} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Drawdown</CardTitle></CardHeader>
          <CardContent>
            <DrawdownChart points={r.equityCurve} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Monthly returns (%)</CardTitle></CardHeader>
        <CardContent>
          <MonthlyHeatmap monthly={r.monthlyReturns} />
        </CardContent>
      </Card>

      <Tabs defaultValue="trades">
        <TabsList>
          <TabsTrigger value="trades">Trades ({r.trades.length})</TabsTrigger>
          <TabsTrigger value="assumptions">Assumptions</TabsTrigger>
          {r.split && <TabsTrigger value="split">Train / test</TabsTrigger>}
          {r.walkForward.length > 0 && <TabsTrigger value="wf">Walk-forward</TabsTrigger>}
          {r.sensitivity && <TabsTrigger value="sens">Sensitivity</TabsTrigger>}
        </TabsList>

        <TabsContent value="trades">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Entry</TableHead>
                    <TableHead>Exit</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Entry → Exit</TableHead>
                    <TableHead className="text-right">Net P&L</TableHead>
                    <TableHead className="text-right">Return</TableHead>
                    <TableHead>Why</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.trades.slice().reverse().slice(0, 100).map((t, i) => (
                    <TableRow key={i}>
                      <TableCell className="text-xs">{fmtDate(t.entryTs)}</TableCell>
                      <TableCell className="text-xs">{fmtDate(t.exitTs)}</TableCell>
                      <TableCell className="text-right tabular">{t.qty}</TableCell>
                      <TableCell className="text-right tabular text-xs">{t.entryPrice.toFixed(2)} → {t.exitPrice.toFixed(2)}</TableCell>
                      <TableCell className="text-right"><PnlBadge value={t.netPnl} format={(v) => fmtINR(v, true)} /></TableCell>
                      <TableCell className="text-right"><PnlBadge value={t.returnPct} /></TableCell>
                      <TableCell className="max-w-[280px] text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">In:</span> {t.entryReason}<br />
                        <span className="font-medium text-foreground">Out:</span> {t.exitReason}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="assumptions">
          <Card>
            <CardContent className="grid gap-2 py-4 text-sm">
              <Assump k="Initial capital" v={fmtINR(r.config.initialCapital)} />
              <Assump k="Position size" v={`${r.config.positionSizePct}% of equity, long-only, one position at a time`} />
              <Assump k="Execution" v="Signals on close of bar i → executed at open of bar i+1 (no look-ahead)" />
              <Assump k="Slippage" v={`${r.config.slippagePct}% against you on every fill`} />
              <Assump k="Brokerage" v={`min(₹${r.config.brokerage.flatPerOrder}, ${r.config.brokerage.pctPerOrder}% of value)`} />
              <Assump k="STT" v={`delivery ${r.config.stt.deliveryBuy}% buy / ${r.config.stt.deliverySell}% sell · intraday sell ${r.config.stt.intradaySell}%`} />
              <Assump k="Exchange + SEBI" v={`${r.config.exchangeFeePct}% + ₹${r.config.sebiFeePerCrore}/crore`} />
              <Assump k="GST / stamp duty" v={`${r.config.gstPct}% on service charges · ${r.config.stampDutyPct}% on buys`} />
              <Assump k="Product" v={r.config.product} />
              <Assump k="Benchmark" v={`${r.config.benchmark} buy & hold, same window`} />
              <Assump k="Risk-free rate" v={`${r.config.riskFreePct}% annualised`} />
              <Assump k="Data" v={`${r.dataInfo.source} · ${r.dataInfo.from} → ${r.dataInfo.to} · ${r.dataInfo.bars} bars · ${r.dataInfo.missingBars} gaps flagged`} />
              <p className="mt-2 text-xs text-muted-foreground">
                Rates are indicative defaults — edit them to match your broker&apos;s charge sheet. Survivorship bias: delisted companies are absent from the universe, so results are optimistic.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        {r.split && (
          <TabsContent value="split">
            <Card>
              <CardContent className="py-4">
                <p className="text-sm text-muted-foreground">
                  In-sample (train): {fmtDate(r.split.trainFrom)} → {fmtDate(r.split.trainTo)} ({r.split.trainBars} bars) ·
                  Out-of-sample (test): {fmtDate(r.split.testFrom)} → {fmtDate(r.split.testTo)} ({r.split.testBars} bars)
                </p>
                <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Metric label="Train CAGR" value={pct(r.split.train.cagrPct)} />
                  <Metric label="Test CAGR" value={pct(r.split.test.cagrPct)} tone={r.split.test.cagrPct < 0 ? "bad" : undefined} />
                  <Metric label="Train Sharpe" value={fmtNum(r.split.train.sharpe)} />
                  <Metric label="Test Sharpe" value={fmtNum(r.split.test.sharpe)} tone={r.split.test.sharpe < 0 ? "bad" : undefined} />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  A large gap between train and test is the classic overfitting signature — trust the test numbers more.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {r.walkForward.length > 0 && (
          <TabsContent value="wf">
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Test window</TableHead>
                      <TableHead className="text-right">CAGR</TableHead>
                      <TableHead className="text-right">Sharpe</TableHead>
                      <TableHead className="text-right">Max DD</TableHead>
                      <TableHead className="text-right">Trades</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.walkForward.map((w, i) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs">{fmtDate(w.testFrom)} → {fmtDate(w.testTo)}</TableCell>
                        <TableCell className="text-right"><PnlBadge value={w.testCagrPct} /></TableCell>
                        <TableCell className="text-right tabular">{fmtNum(w.testSharpe)}</TableCell>
                        <TableCell className="text-right tabular">{pct(w.testMaxDdPct)}</TableCell>
                        <TableCell className="text-right tabular">{w.trades}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {r.sensitivity && (
          <TabsContent value="sens">
            <Card>
              <CardContent className="py-4">
                <SensitivityHeatmap cells={r.sensitivity.cells} paramA={r.sensitivity.paramA} paramB={r.sensitivity.paramB} steps={r.config.sensitivity.steps} />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function Metric({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" | "up" }) {
  return (
    <div className="rounded-lg border bg-card p-3 shadow-card">
      <p className="metric-label">{label}</p>
      <p className={`mt-1 text-lg font-bold tabular ${tone === "bad" ? "text-danger" : tone === "up" ? "text-success" : ""}`}>{value}</p>
      {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Assump({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4 border-b pb-1.5">
      <span className="text-muted-foreground">{k}</span>
      <span className="text-right font-medium">{v}</span>
    </div>
  );
}
