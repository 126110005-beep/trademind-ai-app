"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeft, ArrowRightLeft, Star } from "lucide-react";
import { api } from "@/lib/client/api";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import type { OverlayToggles } from "@/components/charts/price-chart";
import { OrderTicketDialog } from "@/components/shell/order-ticket";
import type { Candle } from "@/lib/engine/types";
import type { InstrumentInfo, Quote } from "@/lib/market/types";

const PriceChart = dynamic(
  () => import("@/components/charts/price-chart").then((mod) => mod.PriceChart),
  { ssr: false, loading: () => <div className="h-[420px] w-full animate-pulse rounded-lg bg-muted" aria-label="Loading chart" /> }
);

interface CandlesResp {
  instrument: InstrumentInfo;
  candles: Candle[];
  source: string;
  missingBars: number;
  market: { state: string; label: string };
  asOf: string;
}

const TIMEFRAMES = ["1D", "1W", "1M"] as const;

export function InstrumentView({ symbol }: { symbol: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("1D");
  const [overlays, setOverlays] = useState<OverlayToggles>({ sma: true, ema: false, bollinger: false, rsi: false, macd: false });
  const [ticketOpen, setTicketOpen] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["candles", symbol, timeframe],
    queryFn: () => api<CandlesResp>(`/api/candles/${encodeURIComponent(symbol)}?timeframe=${timeframe}&limit=1500`),
    refetchInterval: 30_000,
  });
  // Weekly/monthly series are aggregated; key stats (52-week range, average
  // volume) must always come from DAILY bars. Same query key as above when
  // timeframe is 1D, so it is only fetched for 1W/1M.
  const dailyCandles = useQuery({
    queryKey: ["candles", symbol, "1D"],
    queryFn: () => api<CandlesResp>(`/api/candles/${encodeURIComponent(symbol)}?timeframe=1D&limit=1500`),
    enabled: timeframe !== "1D",
    refetchInterval: 30_000,
  });

  const quote = useQuery({
    queryKey: ["quote", symbol],
    queryFn: () => api<{ quotes: Quote[] }>(`/api/quotes?symbols=${symbol}`),
    refetchInterval: 20_000,
  });
  const q = quote.data?.quotes[0];

  const watchlists = useQuery({ queryKey: ["watchlists"], queryFn: () => api<{ watchlists: { id: string; name: string; items: { id: string; symbol: string }[] }[] }>("/api/watchlists") });
  const primaryList = watchlists.data?.watchlists[0];
  const inWatchlist = primaryList?.items.some((i) => i.symbol === symbol);

  const addToWatchlist = useMutation({
    mutationFn: async () => {
      if (!primaryList) throw new Error("No watchlist found");
      await api(`/api/watchlists/${primaryList.id}/items`, { method: "POST", body: { symbol } });
    },
    onSuccess: () => {
      toast.success(`${symbol} added to ${primaryList?.name}`);
      qc.invalidateQueries({ queryKey: ["watchlists"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Key stats from the last 250 DAILY bars
  const stats = useMemo(() => {
    const cs = (timeframe === "1D" ? data : dailyCandles.data)?.candles ?? [];
    if (cs.length === 0) return null;
    const last = cs[cs.length - 1];
    const year = cs.slice(-250);
    const avgVol = year.reduce((a, c) => a + c.volume, 0) / Math.max(year.length, 1);
    const ret = year[0].close > 0 ? ((last.close - year[0].close) / year[0].close) * 100 : 0;
    const hi = Math.max(...year.map((c) => c.high));
    const lo = Math.min(...year.map((c) => c.low));
    return { last, ret52w: ret, hi52w: hi, lo52w: lo, avgVol, bars: cs.length };
  }, [data, dailyCandles.data, timeframe]);

  if (isLoading) return <div aria-busy="true" aria-label="Loading instrument" className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-24 w-full" /><Skeleton className="h-[420px] w-full" /></div>;
  if (error || !data) {
    return (
      <ErrorState
        title="Instrument details couldn’t load"
        description={error instanceof Error ? error.message : "Check the symbol and try again."}
        action={<div className="flex gap-2"><Button variant="outline" onClick={() => refetch()}>Retry</Button><Button variant="ghost" onClick={() => router.push("/markets")}><ArrowLeft className="h-4 w-4" aria-hidden /> Back to markets</Button></div>}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">{symbol}</h1>
            <Badge variant={data.source === "DEMO_SIMULATED" ? "demo" : "success"}>
              {data.source === "DEMO_SIMULATED" ? "DEMO data" : "Real market data"}
            </Badge>
            {data.market && <Badge variant={data.market.state === "OPEN" ? "success" : "secondary"}>{data.market.label}</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.instrument.name} · {data.instrument.exchange} · {data.instrument.sector}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => addToWatchlist.mutate()}
            disabled={addToWatchlist.isPending || inWatchlist}
          >
            <Star className="h-4 w-4" aria-hidden /> {inWatchlist ? "In watchlist" : "Add to watchlist"}
          </Button>
          <Button size="sm" onClick={() => setTicketOpen(true)}>
            <ArrowRightLeft className="h-4 w-4" aria-hidden /> Paper order
          </Button>
        </div>
      </div>

      {/* Quote strip */}
      {quote.isError && (
        <ErrorState title="Live quote unavailable" description="Chart history is available; retry to refresh the current quote." action={<Button variant="outline" size="sm" onClick={() => quote.refetch()}>Retry quote</Button>} />
      )}
      {watchlists.isError && <p role="alert" className="text-sm text-danger">Watchlists couldn’t load. The instrument page is still available.</p>}

      <div className="flex flex-wrap items-baseline gap-4 rounded-lg border border-border bg-card p-4 shadow-sm">
        <span className="text-3xl font-bold tabular">
          {q ? q.lastPrice.toLocaleString("en-IN", { minimumFractionDigits: 2 }) : "—"}
        </span>
        {q && <PnlBadge value={q.changePct} format={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}% (${q.change >= 0 ? "+" : ""}${q.change.toFixed(2)})`} className="text-base" />}
        <div className="grid grid-cols-2 gap-3 text-sm text-muted-foreground sm:grid-cols-4 sm:gap-4">
          <span>Open: <b className="text-foreground tabular">{q?.dayOpen?.toFixed(2) ?? "—"}</b></span>
          <span>High: <b className="text-foreground tabular">{q?.dayHigh?.toFixed(2) ?? "—"}</b></span>
          <span>Low: <b className="text-foreground tabular">{q?.dayLow?.toFixed(2) ?? "—"}</b></span>
          <span>Vol: <b className="text-foreground tabular">{q?.volume?.toLocaleString("en-IN") ?? "—"}</b></span>
        </div>
        <span className="ml-auto text-xs text-muted-foreground">
          Source: {data.source} · {new Date(data.asOf).toLocaleString("en-IN")}
        </span>
      </div>

      {/* Chart card */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0">
          <div className="flex gap-1" role="tablist" aria-label="Timeframe">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                role="tab"
                aria-selected={timeframe === tf}
                onClick={() => setTimeframe(tf)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${timeframe === tf ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
              >
                {tf}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                ["sma", "SMA 50/200"],
                ["ema", "EMA 20"],
                ["bollinger", "Bollinger"],
                ["rsi", "RSI 14"],
                ["macd", "MACD"],
              ] as [keyof OverlayToggles, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setOverlays({ ...overlays, [key]: !overlays[key] })}
                className={`rounded-full border px-2.5 py-0.5 ${overlays[key] ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"}`}
                aria-pressed={overlays[key]}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {data.candles.length === 0 ? (
            <EmptyState title="No price history available" description="There are no candles for this symbol and timeframe." />
          ) : (
            <PriceChart candles={data.candles} overlays={overlays} height={420} />
          )}
        </CardContent>
      </Card>

      {/* Key stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="52-week return" value={stats ? `${stats.ret52w >= 0 ? "+" : ""}${stats.ret52w.toFixed(1)}%` : "—"} />
        <StatCard label="52-week high / low" value={stats ? `${stats.hi52w.toFixed(0)} / ${stats.lo52w.toFixed(0)}` : "—"} />
        <StatCard label="Avg daily volume" value={stats ? stats.avgVol.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"} />
        <StatCard label="History loaded" value={stats ? `${stats.bars} daily bars` : "—"} />
      </div>

      {data.missingBars > 0 && (
        <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
          Data freshness note: {data.missingBars} expected trading days are missing from the loaded range (beyond normal holidays). Treat long backtests on this symbol with extra caution.
        </div>
      )}

      <div className="flex gap-3">
        <Button variant="outline" onClick={() => router.push(`/lab/sma_crossover?symbol=${encodeURIComponent(symbol)}`)}>
          Backtest {symbol} →
        </Button>
        <Button variant="ghost" onClick={() => router.push("/markets")}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> All markets
        </Button>
      </div>

      <OrderTicketDialog
        open={ticketOpen}
        onOpenChange={setTicketOpen}
        symbol={symbol}
        defaultPrice={q?.lastPrice}
        onPlaced={() => {
          qc.invalidateQueries({ queryKey: ["portfolio"] });
          qc.invalidateQueries({ queryKey: ["orders"] });
        }}
      />
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="py-4">
        <p className="metric-label">{label}</p>
        <p className="mt-1 text-lg font-bold tabular">{value}</p>
      </CardContent>
    </Card>
  );
}
