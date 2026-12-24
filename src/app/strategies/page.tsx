import Link from "next/link";
import { Globe } from "lucide-react";
import { orm } from "@/lib/prisma";
import { and } from "@prisma/orm-postgres/orm-client";
import { Brand } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtDate } from "@/lib/utils";
import type { BacktestResult } from "@/lib/engine/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shared strategies",
  description: "Community-shared backtests: see full results and copy a transparent strategy into your own Strategy Lab.",
};

interface SharedItem {
  slug: string;
  label: string;
  description: string;
  symbol: string;
  isCustom: boolean;
  createdAt: Date;
  cagrPct: number;
  maxDrawdownPct: number;
  sharpe: number;
  trades: number;
  winRatePct: number;
}

export default async function SharedStrategiesPage() {
  const runs = await orm.BacktestRun.where((m) => and(m.isPublic.eq(true), m.publicSlug.isNotNull()))
    .orderBy((m) => m.createdAt.desc())
    .limit(60)
    .select("label", "description", "strategyId", "publicSlug", "createdAt", "resultsJson")
    .all();

  const items: SharedItem[] = [];
  for (const run of runs) {
    if (!run.publicSlug) continue;
    try {
      const res = JSON.parse(run.resultsJson) as BacktestResult;
      items.push({
        slug: run.publicSlug,
        label: run.label,
        description: run.description,
        symbol: res.symbol,
        isCustom: res.strategyId === "custom" || run.strategyId === "custom",
        createdAt: run.createdAt,
        cagrPct: res.metrics.cagrPct,
        maxDrawdownPct: res.metrics.maxDrawdownPct,
        sharpe: res.metrics.sharpe,
        trades: res.metrics.totalTrades,
        winRatePct: res.metrics.winRatePct,
      });
    } catch {
      // skip unreadable rows
    }
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border/70">
        <div className="container flex h-16 items-center justify-between gap-3">
          <Link href="/" aria-label="TradeMind AI home"><Brand markClassName="h-8 w-8" /></Link>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Sign in</Link>
            <Link href="/signup"><Button size="sm">Create account</Button></Link>
          </div>
        </div>
      </header>

      <main className="container max-w-6xl space-y-6 py-10">
        <div>
          <h1 className="flex items-center gap-2.5 text-3xl font-bold"><Globe className="h-7 w-7 text-primary" aria-hidden /> Shared strategies</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Community-shared backtests. Open one to see its full results, charts and trades, or copy it into your own
            Strategy Lab to change the rules and test them on live market data. Every result here is a historical
            simulation — not investment advice.
          </p>
        </div>

        {items.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="font-medium">No shared strategies yet.</p>
              <p className="mt-1 text-sm text-muted-foreground">Run a backtest, open it, press Share, and publish the first one.</p>
              <Link href="/lab" className="mt-4 inline-block"><Button size="sm">Open Strategy Lab</Button></Link>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((it) => (
              <Link
                key={it.slug}
                href={`/strategies/${it.slug}`}
                className="group rounded-xl border bg-card p-5 shadow-card transition-shadow hover:shadow-pop"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">{it.symbol}</Badge>
                  <Badge variant="outline">{it.isCustom ? "Custom rules" : "Built-in strategy"}</Badge>
                </div>
                <h2 className="mt-3 font-semibold group-hover:text-primary">{it.label}</h2>
                {it.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{it.description}</p>}
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-secondary/60 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">CAGR</p>
                    <p className={`text-sm font-bold tabular ${it.cagrPct >= 0 ? "text-success" : "text-danger"}`}>{it.cagrPct.toFixed(1)}%</p>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Max DD</p>
                    <p className="text-sm font-bold tabular">{it.maxDrawdownPct.toFixed(1)}%</p>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Sharpe</p>
                    <p className="text-sm font-bold tabular">{it.sharpe.toFixed(2)}</p>
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {it.trades} trades · win rate {it.winRatePct.toFixed(0)}% · shared {fmtDate(it.createdAt)}
                </p>
                <p className="mt-3 text-xs font-medium text-primary group-hover:underline">View results →</p>
              </Link>
            ))}
          </div>
        )}

        <p className="text-xs leading-relaxed text-muted-foreground">
          TradeMind AI is a research tool. Shared backtests use historical daily data with assumed costs and slippage.
          Past performance does not predict future returns. Market investments involve risk.
        </p>
      </main>
    </div>
  );
}
