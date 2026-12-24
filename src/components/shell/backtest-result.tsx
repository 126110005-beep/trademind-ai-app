"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Check, Copy, FileDown, FileText, Printer, Share2, StepBack, StepForward } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { downloadCsv, downloadText } from "@/lib/client/download";
import { fmtINR, fmtNum, fmtDate, fmtDateTime } from "@/lib/utils";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { describeCondition } from "@/lib/engine/custom";
import { replayEventsAt } from "@/lib/engine/replay";
import type { BacktestResult } from "@/lib/engine/types";

/** Percent formatter for values already expressed in percent. */
const pct = (v: number, d = 1) => `${v >= 0 ? "" : ""}${v.toFixed(d)}%`;

interface BacktestRunResponse {
  run: {
    id: string;
    label: string;
    strategyId: string;
    createdAt: string;
    shared: boolean;
    slug: string | null;
    description: string;
    result: BacktestResult;
  };
}

interface ShareResponse {
  shared: boolean;
  slug: string | null;
  url: string | null;
  description?: string;
}

const EquityChart = dynamic(
  () => import("@/components/charts/results-charts").then((mod) => mod.EquityChart),
  { ssr: false }
);
const DrawdownChart = dynamic(
  () => import("@/components/charts/results-charts").then((mod) => mod.DrawdownChart),
  { ssr: false }
);
const MonthlyHeatmap = dynamic(
  () => import("@/components/charts/results-charts").then((mod) => mod.MonthlyHeatmap),
  { ssr: false }
);
const SensitivityHeatmap = dynamic(
  () => import("@/components/charts/results-charts").then((mod) => mod.SensitivityHeatmap),
  { ssr: false }
);

export function BacktestResultView({ runId }: { runId: string }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["backtest", runId],
    queryFn: () => api<BacktestRunResponse>(`/api/backtests/${runId}`),
  });

  const [showShare, setShowShare] = useState(false);
  const [shareState, setShareState] = useState<ShareResponse | null>(null);
  const [shareDesc, setShareDesc] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const share = useMutation({
    mutationFn: (input: { shared: boolean; description?: string }) =>
      api<ShareResponse>(`/api/backtests/${runId}/share`, { method: "POST", body: input }),
    onSuccess: (res) => {
      setShareState(res);
      setShareDesc(null);
      qc.invalidateQueries({ queryKey: ["backtest", runId] });
      qc.invalidateQueries({ queryKey: ["backtest-list"] });
      toast.success(res.shared ? "Public link is on" : "Public link turned off");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <Skeleton className="h-[720px] w-full" />;
  if (error || !data) {
    return (
      <ErrorState
        title="Backtest couldn’t load"
        description="The run may be unavailable. Retry or return to your saved runs."
        action={<div className="flex gap-2"><Button variant="outline" onClick={() => refetch()}>Retry</Button><Link href="/backtests"><Button variant="ghost">All backtests</Button></Link></div>}
      />
    );
  }

  const r = data.run.result;
  const m = r.metrics;
  const shared = shareState?.shared ?? data.run.shared;
  const slug = shareState?.slug ?? data.run.slug;
  const description = shareState?.description ?? data.run.description ?? "";
  const descValue = shareDesc ?? description;

  const exportTrades = () => {
    downloadCsv(`trademind-trades-${runId.slice(0, 8)}.csv`, r.trades as unknown as Record<string, unknown>[]);
    toast.success("Trade CSV downloaded");
  };
  const exportEquity = () => {
    downloadCsv(
      `trademind-equity-${runId.slice(0, 8)}.csv`,
      r.equityCurve.map((p) => ({
        date: p.ts,
        equity: Number(p.equity.toFixed(2)),
        benchmark: Number(p.benchmark.toFixed(2)),
        drawdownPct: Number((p.drawdownPct * 100).toFixed(2)),
        exposurePct: Number((p.exposure * 100).toFixed(2)),
      }))
    );
    toast.success("Equity CSV downloaded");
  };
  const exportReport = () => {
    const lines = [
      `TradeMind AI — Backtest report`,
      `Run: ${data.run.label}`,
      `Strategy: ${r.strategyId} · Symbol: ${r.symbol}`,
      `Params: ${JSON.stringify(r.params)}`,
      `Data: ${r.dataInfo.from} → ${r.dataInfo.to} (${r.dataInfo.bars} bars, source ${r.dataInfo.source})`,
      ``,
      `CAGR: ${m.cagrPct.toFixed(2)}% | Max DD: ${m.maxDrawdownPct.toFixed(2)}% | Sharpe: ${m.sharpe.toFixed(2)} | Sortino: ${m.sortino.toFixed(2)} | Calmar: ${(m.calmar ?? 0).toFixed(2)}`,
      `Win rate: ${m.winRatePct.toFixed(1)}% | Trades: ${m.totalTrades} | Turnover: ${m.turnoverX.toFixed(1)}x | Exposure: ${m.exposurePct.toFixed(1)}%`,
      `Expectancy per trade: ${fmtINR(m.expectancy ?? 0, true)} | Avg win: ${fmtINR(m.avgWin ?? 0, true)} | Avg loss: ${fmtINR(m.avgLoss ?? 0, true)} | Payoff: ${(m.payoffRatio ?? 0).toFixed(2)} | Max losing streak: ${m.maxConsecutiveLosses ?? 0}`,
      `Benchmark (NIFTY 50) CAGR: ${m.benchmarkCagrPct.toFixed(2)}% | Alpha: ${m.alphaPct.toFixed(2)}pp`,
      `Total charges: ${fmtINR(m.totalCharges)}`,
      ``,
      `Warnings:`,
      ...r.warnings.map((w) => `- ${w}`),
      ``,
      `DISCLAIMER: simulated/historical data; not advice; past performance does not predict future results.`,
    ];
    downloadText(`trademind-report-${runId.slice(0, 8)}.txt`, lines.join("\n"));
    toast.success("Summary downloaded");
  };
  const copyShareLink = async () => {
    if (!slug) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/strategies/${slug}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy. Select the link and copy it.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => window.history.back()}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back
        </Button>
        <h1 className="text-2xl font-bold">{data.run.label}</h1>
        <Badge variant="demo">{r.dataInfo.source}</Badge>
        {r.strategyId === "custom" && <Badge variant="secondary">Custom rules</Badge>}
        {shared && <Badge variant="success">Public</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={exportTrades}><FileDown className="h-4 w-4" aria-hidden /> Trades CSV</Button>
          <Button variant="outline" size="sm" onClick={exportEquity}><FileDown className="h-4 w-4" aria-hidden /> Equity CSV</Button>
          <Button variant="outline" size="sm" onClick={exportReport}><FileText className="h-4 w-4" aria-hidden /> Summary</Button>
          <Link href={`/backtests/${runId}/report`}>
            <Button variant="outline" size="sm"><Printer className="h-4 w-4" aria-hidden /> PDF report</Button>
          </Link>
          <Button variant={showShare || shared ? "secondary" : "default"} size="sm" onClick={() => setShowShare((v) => !v)}>
            <Share2 className="h-4 w-4" aria-hidden /> Share
          </Button>
        </div>
      </div>

      {(showShare || shared) && (
        <Card className="border-primary/25 no-print">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Share2 className="h-4 w-4 text-primary" aria-hidden /> Share this backtest publicly</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              A public link shows the results, charts and trades on the Shared strategies page. Your name and email are not shown.
              Anyone can copy the strategy into their own lab.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Short description for the public page"
                placeholder="Optional short description (for example: 50/200 crossover on Reliance, 5-year test)"
                maxLength={280}
                className="min-w-[240px] flex-1"
                value={descValue}
                onChange={(e) => setShareDesc(e.target.value)}
              />
              {!shared ? (
                <Button size="sm" disabled={share.isPending} onClick={() => share.mutate({ shared: true, description: descValue })}>
                  Publish public link
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" disabled={share.isPending} onClick={() => share.mutate({ shared: true, description: descValue })}>
                    Save description
                  </Button>
                  <Button variant="outline" size="sm" className="text-danger" disabled={share.isPending} onClick={() => share.mutate({ shared: false })}>
                    Stop sharing
                  </Button>
                </>
              )}
            </div>
            {shared && slug && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-secondary/40 p-2.5 text-sm">
                <Link href={`/strategies/${slug}`} target="_blank" className="min-w-0 flex-1 truncate font-medium text-primary hover:underline">
                  /strategies/{slug}
                </Link>
                <Button variant="outline" size="sm" onClick={copyShareLink}>
                  {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? "Copied" : "Copy link"}
                </Button>
                <Link href={`/strategies/${slug}`} target="_blank">
                  <Button variant="ghost" size="sm">Open page</Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}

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
        <Metric label="Calmar" value={fmtNum(m.calmar ?? 0)} sub="CAGR ÷ max drawdown" />
        <Metric label="Win rate" value={pct(m.winRatePct)} sub={`${m.totalTrades} trades`} />
        <Metric label="Profit factor" value={fmtNum(m.profitFactor)} sub={`Avg hold ${m.avgHoldingDays.toFixed(0)}d`} />
        <Metric label="Expectancy / trade" value={fmtINR(m.expectancy ?? 0, true)} sub="average net P&L" tone={(m.expectancy ?? 0) < 0 ? "bad" : undefined} />
        <Metric label="Avg win / Avg loss" value={`${fmtINR(m.avgWin ?? 0, true)} / ${fmtINR(m.avgLoss ?? 0, true)}`} sub={`Payoff ratio ${fmtNum(m.payoffRatio ?? 0)}`} />
        <Metric label="Max losing streak" value={String(m.maxConsecutiveLosses ?? 0)} sub="trades in a row" />
        <Metric label="Exposure" value={pct(m.exposurePct)} sub={`Turnover ${m.turnoverX.toFixed(1)}x`} />
        <Metric label="Volatility (ann.)" value={pct(m.volatilityAnnPct)} sub={`Alpha ${pct(m.alphaPct)}`} />
        <Metric label="Final equity" value={fmtINR(m.finalEquity)} sub={`from ${fmtINR(r.config.initialCapital)}`} />
        <Metric label="Total charges" value={fmtINR(m.totalCharges)} sub={`slippage ${r.config.slippagePct}%`} />
        <Metric label="Best month" value={pct(m.bestMonthPct)} tone="up" />
        <Metric label="Worst month" value={pct(m.worstMonthPct)} tone={m.worstMonthPct < -10 ? "bad" : undefined} />
        <Metric label="Generated" value={fmtDateTime(r.generatedAt)} sub={`${r.dataInfo.bars} bars`} />
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Equity curve vs NIFTY 50 buy &amp; hold</CardTitle></CardHeader>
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
          <TabsTrigger value="replay">Replay</TabsTrigger>
          <TabsTrigger value="trades">Trades ({r.trades.length})</TabsTrigger>
          <TabsTrigger value="assumptions">Assumptions</TabsTrigger>
          {r.split && <TabsTrigger value="split">Train / test</TabsTrigger>}
          {r.walkForward.length > 0 && <TabsTrigger value="wf">Walk-forward</TabsTrigger>}
          {r.sensitivity && <TabsTrigger value="sens">Sensitivity</TabsTrigger>}
        </TabsList>

        <TabsContent value="replay">
          <BacktestReplay result={r} />
        </TabsContent>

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
                    <TableHead className="text-right">Net P&amp;L</TableHead>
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
              {r.rules && (
                <div className="mt-2 rounded-md border p-3 text-xs leading-relaxed">
                  <p className="font-semibold text-sm">Custom rules</p>
                  {r.rules.entry.map((c, i) => (
                    <p key={`en-${i}`}><span className="text-muted-foreground">Entry {i + 1} (all must match):</span> {describeCondition(c)}</p>
                  ))}
                  {r.rules.exit.length > 0 ? (
                    r.rules.exit.map((c, i) => (
                      <p key={`ex-${i}`}><span className="text-muted-foreground">Exit {i + 1} (any may match):</span> {describeCondition(c)}</p>
                    ))
                  ) : (
                    <p className="text-muted-foreground">No indicator exit rules.</p>
                  )}
                  <p className="text-muted-foreground">
                    Risk exits: stop-loss {r.rules.stopLossPct}% · target {r.rules.targetPct}% · trailing stop {r.rules.trailingStopPct}% · max holding {r.rules.maxHoldingDays} days (0 = off)
                  </p>
                </div>
              )}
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
                      <TableHead className="text-right">Closed trades</TableHead>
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

function BacktestReplay({ result }: { result: BacktestResult }) {
  const [index, setIndex] = useState(0);
  const points = result.equityCurve;
  const point = points[index];
  if (!point) {
    return <Card><CardContent className="py-5 text-sm text-muted-foreground">This backtest has no daily replay points.</CardContent></Card>;
  }

  const events = replayEventsAt(point.ts, result.trades);
  const date = fmtDate(point.ts);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Daily backtest replay</CardTitle>
        <p className="text-sm text-muted-foreground">
          Step through the saved equity curve and inspect recorded trade events. This does not reconstruct intraday prices or candle paths.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <EquityChart points={points.slice(0, index + 1)} height={240} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={index === 0} onClick={() => setIndex((current) => Math.max(0, current - 1))}>
            <StepBack className="h-4 w-4" aria-hidden /> Previous day
          </Button>
          <Button variant="outline" size="sm" disabled={index === points.length - 1} onClick={() => setIndex((current) => Math.min(points.length - 1, current + 1))}>
            Next day <StepForward className="h-4 w-4" aria-hidden />
          </Button>
          <span className="ml-auto text-sm font-medium tabular">{date} · {index + 1} / {points.length}</span>
        </div>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Replay day
          <input
            type="range"
            min={0}
            max={points.length - 1}
            value={index}
            aria-label="Replay day"
            onChange={(event) => setIndex(Number(event.target.value))}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-4" aria-live="polite">
          <Metric label="Strategy equity" value={fmtINR(point.equity)} />
          <Metric label="NIFTY 50 baseline" value={fmtINR(point.benchmark)} />
          <Metric label="Drawdown" value={pct(point.drawdownPct * 100)} />
          <Metric label="Exposure" value={pct(point.exposure * 100)} />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <ReplayEvents title={`Entries · ${events.entries.length}`} trades={events.entries} reason="entryReason" />
          <ReplayEvents title={`Exits · ${events.exits.length}`} trades={events.exits} reason="exitReason" />
        </div>
        <p className="text-xs text-muted-foreground">
          Historical simulation only. Recorded daily values do not show the path within a day and do not predict future results.
        </p>
      </CardContent>
    </Card>
  );
}

function ReplayEvents({
  title,
  trades,
  reason,
}: {
  title: string;
  trades: BacktestResult["trades"];
  reason: "entryReason" | "exitReason";
}) {
  return (
    <div className="rounded-xl border p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {trades.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No trade event on this day.</p>
      ) : (
        <ul className="mt-2 space-y-2 text-xs">
          {trades.map((trade, tradeIndex) => (
            <li key={`${trade.entryTs}-${tradeIndex}`} className="leading-relaxed">
              <span className="font-medium">{trade.qty} shares</span> · {fmtINR(reason === "entryReason" ? trade.entryPrice : trade.exitPrice, true)} · {trade[reason]}
            </li>
          ))}
        </ul>
      )}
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
