"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { fmtINR, fmtDateTime } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { LineChart, Line, ResponsiveContainer, YAxis, Tooltip as RTooltip } from "recharts";

const INDEX_NAMES: Record<string, string> = {
  NIFTY50: "NIFTY 50",
  BANKNIFTY: "BANK NIFTY",
  SENSEX: "SENSEX",
};

interface IndexCard {
  symbol: string;
  name?: string;
  lastPrice: number;
  changePct: number;
  sparkline: { ts: string; close: number }[];
}
interface Mover { symbol: string; name: string; lastPrice: number; changePct: number }
interface WatchlistResp {
  watchlists: { id: string; name: string; items: { id: string; symbol: string; quote: { lastPrice: number; changePct: number } | null }[] }[];
}
interface PortfolioResp { cash: number; investedValue: number; totalValue: number; unrealizedPnl: number }
interface BacktestList { runs: { id: string; label: string; createdAt: string }[] }
interface AlertsResp { alerts: { id: string; symbol: string; kind: string; threshold: number; status: string }[] }
interface StatusResp { market: { state: string; label: string }; demoMode: boolean }

export default function DashboardPage() {
  const indices = useQuery({ queryKey: ["indices"], queryFn: () => api<{ indices: IndexCard[] }>("/api/market/indices"), refetchInterval: 30_000 });
  const movers = useQuery({ queryKey: ["movers"], queryFn: () => api<{ gainers: Mover[]; losers: Mover[] }>("/api/market/movers"), refetchInterval: 30_000 });
  const status = useQuery({ queryKey: ["market-status"], queryFn: () => api<StatusResp>("/api/market/status"), refetchInterval: 30_000 });
  const watchlists = useQuery({ queryKey: ["watchlists"], queryFn: () => api<WatchlistResp>("/api/watchlists") });
  const portfolio = useQuery({ queryKey: ["portfolio"], queryFn: () => api<PortfolioResp>("/api/portfolio") });
  const backtests = useQuery({ queryKey: ["backtest-list"], queryFn: () => api<BacktestList>("/api/backtests/list") });
  const alerts = useQuery({ queryKey: ["alerts"], queryFn: () => api<AlertsResp>("/api/alerts") });

  const [newSymbol, setNewSymbol] = useState("");
  const primaryList = watchlists.data?.watchlists[0];

  const addToWatchlist = async () => {
    if (!primaryList || !newSymbol.trim()) return;
    try {
      await api(`/api/watchlists/${primaryList.id}/items`, { method: "POST", body: { symbol: newSymbol.trim().toUpperCase() } });
      setNewSymbol("");
      watchlists.refetch();
      toast.success("Added to watchlist");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const removeFromWatchlist = async (itemId: string) => {
    if (!primaryList) return;
    await api(`/api/watchlists/${primaryList.id}/items/${itemId}`, { method: "DELETE" });
    watchlists.refetch();
  };

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {status.data ? (
          <Badge variant={status.data.market.state === "OPEN" ? "success" : "secondary"}>
            {status.data.market.state === "OPEN" && <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-success" aria-hidden />}
            {status.data.market.label}
          </Badge>
        ) : status.isError ? (
          <Badge variant="danger">Market status unavailable</Badge>
        ) : (
          <Skeleton className="h-6 w-40" />
        )}
        <Badge variant="secondary" className="ml-auto max-w-full truncate">
          NSE data · refreshed {fmtDateTime(new Date())}
        </Badge>
      </div>

      {/* Index cards */}
      {indices.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card><CardContent className="py-6"><Skeleton className="h-24 w-full" /></CardContent></Card>
          <Card><CardContent className="py-6"><Skeleton className="h-24 w-full" /></CardContent></Card>
          <Card><CardContent className="py-6"><Skeleton className="h-24 w-full" /></CardContent></Card>
        </div>
      ) : indices.isError ? (
        <ErrorState title="Market indices are unavailable" description="Check the market data connection and try again." action={<Button variant="outline" size="sm" onClick={() => indices.refetch()}>Retry</Button>} />
      ) : !indices.data?.indices.length ? (
        <EmptyState title="No index data right now" description="Market indices will appear when fresh data is available." />
      ) : (
      <div className="grid gap-4 sm:grid-cols-3">
        {(indices.data?.indices ?? Array(3).fill(null)).map((idx, i) =>
          idx ? (
            <Card key={idx.symbol}>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm text-muted-foreground">{idx.name ?? INDEX_NAMES[idx.symbol] ?? idx.symbol}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline justify-between">
                  <p className="text-xl font-bold tabular">{idx.lastPrice.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</p>
                  <PnlBadge value={idx.changePct} />
                </div>
                <div className="mt-2 h-14">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={idx.sparkline.map((s: { close: number }) => ({ v: s.close }))}>
                      <YAxis hide domain={["dataMin", "dataMax"]} />
                      <RTooltip formatter={(v) => fmtINR(Number(v))} labelFormatter={() => ""} contentStyle={{ display: "none" }} />
                      <Line
                        type="monotone"
                        dataKey="v"
                        stroke={idx.sparkline.length > 1 && idx.sparkline[0].close > idx.sparkline[idx.sparkline.length - 1].close ? "hsl(var(--down))" : "hsl(var(--up))"}
                        dot={false}
                        strokeWidth={1.5}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">30-day real trend</p>
              </CardContent>
            </Card>
          ) : (
            <Card key={i}><CardContent className="py-6"><Skeleton className="h-24 w-full" /></CardContent></Card>
          )
        )}
      </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Watchlist */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Watchlist</CardTitle>
            <Link href="/markets" className="text-xs text-primary hover:underline">Find instruments →</Link>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <Input
                name="watchlist-symbol"
                autoComplete="off"
                placeholder="Add symbol, e.g. INFY"
                value={newSymbol}
                onChange={(e) => setNewSymbol(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addToWatchlist()}
                aria-label="Add symbol to watchlist"
              />
              <Button size="sm" onClick={addToWatchlist}><Plus className="h-4 w-4" aria-hidden /> Add</Button>
            </div>
            {watchlists.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : watchlists.isError ? (
              <ErrorState title="Watchlist couldn’t load" description="Your symbols are unchanged. Retry to refresh them." action={<Button variant="outline" size="sm" onClick={() => watchlists.refetch()}>Retry</Button>} />
            ) : !primaryList || primaryList.items.length === 0 ? (
              <EmptyState title="Your watchlist is empty" description="Add symbols above or search the market explorer." />
            ) : (
              <ul className="divide-y">
                {primaryList.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-2">
                    <Link href={`/markets/${item.symbol}`} className="font-medium hover:text-primary">
                      {item.symbol}
                    </Link>
                    <div className="flex items-center gap-3">
                      {item.quote && (
                        <>
                          <span className="tabular text-sm">{item.quote.lastPrice.toLocaleString("en-IN")}</span>
                          <PnlBadge value={item.quote.changePct} />
                        </>
                      )}
                      <button
                        onClick={() => removeFromWatchlist(item.id)}
                        className="rounded p-1 text-muted-foreground hover:text-danger"
                        aria-label={`Remove ${item.symbol}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Movers */}
        <Card>
          <CardHeader><CardTitle className="text-base">Top movers (real NSE quotes)</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <div>
              <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-success"><ArrowUp className="h-3 w-3" aria-hidden /> Gainers</p>
              {movers.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : movers.isError ? (
                <ErrorState title="Market movers unavailable" description="Try again when quote data is available." action={<Button variant="outline" size="sm" onClick={() => movers.refetch()}>Retry</Button>} />
              ) : (
                <ul className="space-y-1.5">
                  {(movers.data?.gainers ?? []).map((m) => (
                    <li key={m.symbol} className="flex items-center justify-between text-sm">
                      <Link href={`/markets/${m.symbol}`} className="hover:text-primary">{m.symbol}</Link>
                      <PnlBadge value={m.changePct} />
                    </li>
                  ))}
                  {movers.data?.gainers.length === 0 && <li className="text-sm text-muted-foreground">No gainers reported.</li>}
                </ul>
              )}
            </div>
            <div>
              <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-danger"><ArrowDown className="h-3 w-3" aria-hidden /> Losers</p>
              {movers.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : movers.isError ? (
                <ErrorState title="Market movers unavailable" description="Try again when quote data is available." action={<Button variant="outline" size="sm" onClick={() => movers.refetch()}>Retry</Button>} />
              ) : (
                <ul className="space-y-1.5">
                  {(movers.data?.losers ?? []).map((m) => (
                    <li key={m.symbol} className="flex items-center justify-between text-sm">
                      <Link href={`/markets/${m.symbol}`} className="hover:text-primary">{m.symbol}</Link>
                      <PnlBadge value={m.changePct} />
                    </li>
                  ))}
                  {movers.data?.losers.length === 0 && <li className="text-sm text-muted-foreground">No decliners reported.</li>}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Portfolio snapshot */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Portfolio (paper)</CardTitle>
            <Link href="/portfolio" className="text-xs text-primary hover:underline">Open →</Link>
          </CardHeader>
          <CardContent>
            {portfolio.isLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : portfolio.isError ? (
              <ErrorState title="Portfolio unavailable" description="Your paper account is unchanged. Retry to refresh its values." action={<Button variant="outline" size="sm" onClick={() => portfolio.refetch()}>Retry</Button>} />
            ) : portfolio.data ? (
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <p className="metric-label">Total value</p>
                  <p className="text-lg font-bold tabular">{fmtINR(portfolio.data?.totalValue ?? 0)}</p>
                </div>
                <div>
                  <p className="metric-label">Cash</p>
                  <p className="text-lg font-bold tabular">{fmtINR(portfolio.data?.cash ?? 0)}</p>
                </div>
                <div>
                  <p className="metric-label">Unrealised P&L</p>
                  <PnlBadge
                    value={portfolio.data?.unrealizedPnl ?? 0}
                    format={(v) => fmtINR(v, true)}
                    className="text-lg"
                  />
                </div>
              </div>
            ) : (
              <EmptyState title="Portfolio data is not available" description="Paper account values will appear here when available." />
            )}
            <p className="mt-3 text-xs text-muted-foreground">Paper account · simulated funds · not real money</p>
          </CardContent>
        </Card>

        {/* Recent backtests + alerts */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Recent backtests</CardTitle>
            <Link href="/backtests" className="text-xs text-primary hover:underline">All runs →</Link>
          </CardHeader>
          <CardContent>
            {backtests.isLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : backtests.isError ? (
              <ErrorState title="Backtests unavailable" description="Your saved runs are unchanged. Retry to load them." action={<Button variant="outline" size="sm" onClick={() => backtests.refetch()}>Retry</Button>} />
            ) : (backtests.data?.runs.length ?? 0) === 0 ? (
              <EmptyState
                title="No backtests yet"
                description="Run your first strategy from the Strategy Lab."
                action={<Link href="/lab"><Button size="sm">Open Strategy Lab</Button></Link>}
              />
            ) : (
              <ul className="space-y-2">
                {backtests.data!.runs.slice(0, 4).map((r) => (
                  <li key={r.id} className="flex items-center justify-between text-sm">
                    <Link href={`/backtests/${r.id}`} className="truncate hover:text-primary">{r.label}</Link>
                    <span className="text-xs text-muted-foreground">{fmtDateTime(r.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
            {alerts.data && alerts.data.alerts.some((a) => a.status === "TRIGGERED") && (
              <div className="mt-3 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-xs text-warning">
                <Link href="/alerts" className="underline">
                  {alerts.data.alerts.filter((a) => a.status === "TRIGGERED").length} alert(s) triggered — view
                </Link>
              </div>
            )}
            {alerts.isError && (
              <div className="mt-3">
                <ErrorState title="Alerts couldn’t load" description="Your alerts are unchanged. Retry to refresh them." action={<Button variant="outline" size="sm" onClick={() => alerts.refetch()}>Retry</Button>} />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Press <kbd className="rounded border bg-secondary px-1">Ctrl</kbd> + <kbd className="rounded border bg-secondary px-1">K</kbd> anywhere for the command palette.
      </p>
    </div>
  );
}
