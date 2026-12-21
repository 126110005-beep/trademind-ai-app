"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CopyPlus, Globe } from "lucide-react";
import { api, ApiClientError } from "@/lib/client/api";
import { fmtINR, fmtNum, fmtDate, fmtDateTime } from "@/lib/utils";
import { Brand } from "@/components/brand";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EquityChart, DrawdownChart, MonthlyHeatmap } from "@/components/charts/results-charts";
import { describeCondition } from "@/lib/engine/custom";
import type { BacktestResult } from "@/lib/engine/types";

const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;

/** Read-only public view of a shared backtest, with a copy-to-lab action. */
export function PublicStrategyView({
  slug,
  label,
  description,
  createdAt,
  strategyId,
  result: r,
  warnings,
}: {
  slug: string;
  label: string;
  description: string;
  createdAt: string;
  strategyId: string;
  result: BacktestResult;
  warnings: string[];
}) {
  const router = useRouter();
  const m = r.metrics;
  const isCustom = r.strategyId === "custom" || strategyId === "custom";

  const copy = useMutation({
    mutationFn: () => api<{ id: string }>(`/api/public/backtests/${slug}/copy`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Copied to your saved strategies. Loading it in the Strategy Builder…");
      router.push("/lab/builder");
    },
    onError: (e: Error) => {
      if (e instanceof ApiClientError && e.status === 401) {
        toast.info("Sign in to copy this strategy into your lab");
        router.push("/login");
        return;
      }
      toast.error(e.message);
    },
  });

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border/70">
        <div className="container flex h-16 items-center justify-between gap-3">
          <Link href="/" aria-label="TradeMind AI home"><Brand markClassName="h-8 w-8" /></Link>
          <div className="flex items-center gap-2">
            <Link href="/strategies" className="hidden text-sm text-muted-foreground hover:text-foreground sm:inline-flex sm:items-center sm:gap-1.5">
              <Globe className="h-4 w-4" aria-hidden /> Shared strategies
            </Link>
            <Button size="sm" onClick={() => copy.mutate()} disabled={copy.isPending}>
              <CopyPlus className="h-4 w-4" aria-hidden /> {copy.isPending ? "Copying…" : "Copy to my lab"}
            </Button>
          </div>
        </div>
      </header>

      <main className="container max-w-5xl space-y-5 py-8">
        <div>
          <Link href="/strategies" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> All shared strategies
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold sm:text-3xl">{label}</h1>
            <Badge variant="demo">{r.dataInfo.source}</Badge>
            <Badge variant="secondary">{r.symbol}</Badge>
            {isCustom && <Badge variant="outline">Custom rules</Badge>}
          </div>
          {description && <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{description}</p>}
          <p className="mt-1 text-xs text-muted-foreground">
            Shared {fmtDate(createdAt)} · backtest generated {fmtDateTime(r.generatedAt)} · data {fmtDate(r.dataInfo.from)} → {fmtDate(r.dataInfo.to)} ({r.dataInfo.bars} daily bars)
          </p>
        </div>

        {warnings.length > 0 && (
          <Card className="border-warning/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-warning">
                <AlertTriangle className="h-4 w-4" aria-hidden /> Read before trusting these numbers ({warnings.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1 pl-4 text-sm text-warning/90">
                {warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <Metric label="CAGR" value={pct(m.cagrPct)} sub={`vs NIFTY ${pct(m.benchmarkCagrPct)}`} />
          <Metric label="Max drawdown" value={pct(m.maxDrawdownPct)} tone={m.maxDrawdownPct > 25 ? "bad" : undefined} />
          <Metric label="Sharpe" value={fmtNum(m.sharpe)} sub={`Sortino ${fmtNum(m.sortino)}`} />
          <Metric label="Calmar" value={fmtNum(m.calmar ?? 0)} />
          <Metric label="Win rate" value={pct(m.winRatePct)} sub={`${m.totalTrades} trades`} />
          <Metric label="Profit factor" value={fmtNum(m.profitFactor)} />
          <Metric label="Expectancy / trade" value={fmtINR(m.expectancy ?? 0, true)} />
          <Metric label="Avg win / Avg loss" value={`${fmtINR(m.avgWin ?? 0, true)} / ${fmtINR(m.avgLoss ?? 0, true)}`} sub={`Payoff ${fmtNum(m.payoffRatio ?? 0)}`} />
          <Metric label="Max losing streak" value={String(m.maxConsecutiveLosses ?? 0)} />
          <Metric label="Exposure" value={pct(m.exposurePct)} />
          <Metric label="Total charges" value={fmtINR(m.totalCharges)} />
          <Metric label="Final equity" value={fmtINR(m.finalEquity)} sub={`from ${fmtINR(r.config.initialCapital)}`} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Equity curve vs NIFTY 50 buy &amp; hold</CardTitle></CardHeader>
            <CardContent><EquityChart points={r.equityCurve} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Drawdown</CardTitle></CardHeader>
            <CardContent><DrawdownChart points={r.equityCurve} /></CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base">Monthly returns (%)</CardTitle></CardHeader>
          <CardContent><MonthlyHeatmap monthly={r.monthlyReturns} /></CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Rules &amp; assumptions</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {r.rules ? (
              <div className="space-y-1 rounded-md border p-3 text-xs leading-relaxed">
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
            ) : (
              <p className="text-xs text-muted-foreground">
                Built-in strategy: {r.strategyId.replace(/_/g, " ")} · params: {Object.entries(r.params).map(([k, v]) => `${k}=${v}`).join(", ") || "defaults"}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Long-only, one position at a time, {r.config.positionSizePct}% of equity per trade, slippage {r.config.slippagePct}%,
              Indian charges (brokerage, STT, exchange, SEBI, GST, stamp duty), signals on close and fills at the next open.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Trades ({r.trades.length})</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto p-0">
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
                {r.trades.slice().reverse().slice(0, 50).map((t, i) => (
                  <TableRow key={i}>
                    <TableCell className="text-xs">{fmtDate(t.entryTs)}</TableCell>
                    <TableCell className="text-xs">{fmtDate(t.exitTs)}</TableCell>
                    <TableCell className="text-right tabular">{t.qty}</TableCell>
                    <TableCell className="text-right tabular text-xs">{t.entryPrice.toFixed(2)} → {t.exitPrice.toFixed(2)}</TableCell>
                    <TableCell className="text-right"><PnlBadge value={t.netPnl} format={(v) => fmtINR(v, true)} /></TableCell>
                    <TableCell className="text-right"><PnlBadge value={t.returnPct} /></TableCell>
                  </TableRow>
                ))}
                {r.trades.length === 0 && (
                  <TableRow><TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">No trades in this test window.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
            {r.trades.length > 50 && (
              <p className="px-4 py-2 text-xs text-muted-foreground">Showing the latest 50 of {r.trades.length} trades. Copy the strategy to your lab to see all trades.</p>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
          <div>
            <p className="font-semibold">Want to change the rules?</p>
            <p className="text-sm text-muted-foreground">Copy this strategy to your Strategy Lab, edit the rules and run your own backtest.</p>
          </div>
          <Button onClick={() => copy.mutate()} disabled={copy.isPending}>
            <CopyPlus className="h-4 w-4" aria-hidden /> {copy.isPending ? "Copying…" : "Copy to my lab"}
          </Button>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          Disclaimer: historical simulation with assumed costs and slippage. Backtests do not predict future returns.
          Survivorship bias may make results look better than reality. TradeMind AI is a research tool and does not give
          investment advice. Market investments involve risk.
        </p>
      </main>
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
