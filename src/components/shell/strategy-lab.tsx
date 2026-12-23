"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Info, Play } from "lucide-react";
import { api } from "@/lib/client/api";
import { getStrategy, defaultParams } from "@/lib/engine/strategies";
import type { Candle, RawSignal } from "@/lib/engine/types";
import type { InstrumentInfo } from "@/lib/market/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { PriceChart, type ChartMarker } from "@/components/charts/price-chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface CandlesResp { candles: Candle[]; source: string; missingBars: number; asOf: string }

/** Align a benchmark series to the symbol's dates (shared helper semantics). */
function alignBenchmark(symbolCandles: Candle[], benchmark: Candle[]): Candle[] {
  const sorted = [...benchmark].sort((a, b) => a.ts.localeCompare(b.ts));
  const out: Candle[] = [];
  let j = 0;
  let current = sorted[0];
  for (const c of symbolCandles) {
    while (j < sorted.length && sorted[j].ts <= c.ts) {
      current = sorted[j];
      j++;
    }
    out.push({ ...current, ts: c.ts });
  }
  return out;
}

export function StrategyLabView({ strategyId }: { strategyId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const strategy = getStrategy(strategyId);

  const [symbol, setSymbol] = useState(params.get("symbol") ?? "RELIANCE");
  const [paramValues, setParamValues] = useState<Record<string, number>>({});
  const [showWhy, setShowWhy] = useState<number | null>(null);

  useEffect(() => {
    if (strategy) setParamValues(defaultParams(strategy));
  }, [strategyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const instruments = useQuery({ queryKey: ["instruments-all"], queryFn: () => api<{ instruments: InstrumentInfo[] }>("/api/instruments?limit=200") });
  const candles = useQuery({
    queryKey: ["lab-candles", symbol],
    queryFn: () => api<CandlesResp>(`/api/candles/${encodeURIComponent(symbol)}?timeframe=1D&limit=1500`),
  });
  // Benchmark series so the momentum-rotation preview matches the backtest
  // (the strategy compares the stock against NIFTY 50).
  const benchmark = useQuery({
    queryKey: ["lab-candles", "NIFTY50"],
    queryFn: () => api<CandlesResp>(`/api/candles/NIFTY50?timeframe=1D&limit=1500`),
  });

  // Live signal preview on the loaded candles (client-side, same engine code).
  const signals: RawSignal[] = useMemo(() => {
    if (!strategy || !candles.data || candles.data.candles.length < 60 || Object.keys(paramValues).length === 0) return [];
    try {
      const bench = benchmark.data?.candles;
      const benchAligned =
        bench && bench.length > 100
          ? alignBenchmark(candles.data.candles, bench)
          : undefined;
      return strategy.signals(candles.data.candles, paramValues, benchAligned);
    } catch {
      return [];
    }
  }, [strategy, candles.data, benchmark.data, paramValues]);

  const markers: ChartMarker[] = useMemo(
    () =>
      signals.slice(-40).map((s) => ({
        time: candles.data!.candles[Math.min(s.index + 1, candles.data!.candles.length - 1)].ts,
        position: s.side === "BUY" ? ("belowBar" as const) : ("aboveBar" as const),
        color: s.side === "BUY" ? "hsl(152 60% 34%)" : "hsl(352 74% 47%)",
        shape: s.side === "BUY" ? ("arrowUp" as const) : ("arrowDown" as const),
        text: s.side === "BUY" ? "B" : "S",
      })),
    [signals, candles.data]
  );

  const run = useMutation({
    mutationFn: async () => {
      const res = await api<{ runId: string }>("/api/backtests", {
        method: "POST",
        body: { strategyId, symbol, params: paramValues },
      });
      return res;
    },
    onSuccess: (res) => {
      toast.success("Backtest complete");
      router.push(`/backtests/${res.runId}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!strategy) {
    return <p className="py-12 text-center text-muted-foreground">Unknown strategy.</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{strategy.name}</h1>
        <Badge variant="secondary">Signals previewed on real daily data</Badge>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Explanation panel */}
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><Info className="h-4 w-4 text-primary" aria-hidden /> Plain English</CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-relaxed text-muted-foreground">
              {strategy.plainEnglish}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">How it works</CardTitle></CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
                {strategy.howItWorks.map((h) => <li key={h}>{h}</li>)}
              </ol>
            </CardContent>
          </Card>
          <Card className="border-warning/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base text-warning">
                <AlertTriangle className="h-4 w-4" aria-hidden /> Risks
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 pl-4 text-sm text-warning/90">
                {strategy.risks.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </CardContent>
          </Card>

          {/* Parameters */}
          <Card>
            <CardHeader><CardTitle className="text-base">Parameters</CardTitle></CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="lab-symbol">Instrument</Label>
                <Select value={symbol} onValueChange={setSymbol} disabled={instruments.isLoading || instruments.isError}>
                  <SelectTrigger id="lab-symbol"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    {(instruments.data?.instruments ?? []).filter((i) => !i.isIndex).map((i) => (
                      <SelectItem key={i.symbol} value={i.symbol}>{i.symbol} — {i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {instruments.isLoading && <Skeleton className="h-10 w-full" />}
              {instruments.isError && <ErrorState title="Instrument list unavailable" description="Retry to load the market instruments." action={<Button variant="outline" size="sm" onClick={() => instruments.refetch()}>Retry</Button>} />}
              {strategy.params.map((p) => (
                <div key={p.key} className="grid gap-1">
                  <Label htmlFor={`p-${p.key}`} className="flex justify-between">
                    <span>{p.label}</span>
                    <Input
                      id={`p-${p.key}`}
                      type="number"
                      className="h-6 w-20 text-right text-xs"
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      value={paramValues[p.key] ?? p.default}
                      onChange={(e) => setParamValues({ ...paramValues, [p.key]: Number(e.target.value) })}
                    />
                  </Label>
                  <input
                    type="range"
                    aria-label={p.label}
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={paramValues[p.key] ?? p.default}
                    onChange={(e) => setParamValues({ ...paramValues, [p.key]: Number(e.target.value) })}
                    className="w-full accent-[hsl(var(--primary))]"
                  />
                  <p className="text-[10px] text-muted-foreground">{p.help} · range {p.min}–{p.max}</p>
                </div>
              ))}
              <Button onClick={() => run.mutate()} disabled={run.isPending || candles.isLoading || candles.isError || !candles.data?.candles.length}>
                <Play className="h-4 w-4" aria-hidden /> {run.isPending ? "Running backtest…" : "Run backtest"}
              </Button>
              <p className="text-[10px] text-muted-foreground">
                Includes Indian charges, slippage, train/test split and sensitivity analysis. No
                look-ahead: signals execute on the next day&apos;s open.
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Chart + signals */}
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">{symbol} · daily</CardTitle>
              <span className="text-xs text-muted-foreground">
                {candles.data ? `${candles.data.candles.length} bars · ${candles.data.source}` : candles.isError ? "Data unavailable" : "Loading…"}
              </span>
            </CardHeader>
            <CardContent>
              {candles.isLoading ? (
                <Skeleton className="h-[420px] w-full" />
              ) : candles.isError ? (
                <ErrorState title="Price history couldn’t load" description="Check the market data connection and retry." action={<Button variant="outline" size="sm" onClick={() => candles.refetch()}>Retry</Button>} />
              ) : !candles.data?.candles.length ? (
                <EmptyState title="No price history available" description="Choose another instrument or try again later." />
              ) : (
                <PriceChart candles={candles.data.candles} overlays={{ sma: false, ema: false, bollinger: false, rsi: false, macd: false }} markers={markers} height={420} />
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Markers show the last {markers.length} signals from the current parameters (B = buy, S = sell), placed on the execution bar.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Why did it trade? — signal log</CardTitle>
              <span className="text-xs text-muted-foreground">{signals.length} signals</span>
            </CardHeader>
            <CardContent>
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {signals.slice().reverse().slice(0, 30).map((s, i) => {
                  const idx = signals.length - 1 - i;
                  return (
                    <li key={idx} className="rounded-md border p-2.5 text-sm">
                      <button className="flex w-full items-center gap-2 text-left" onClick={() => setShowWhy(showWhy === idx ? null : idx)}>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${s.side === "BUY" ? "bg-success/15 text-success" : "bg-danger/15 text-danger"}`}>
                          {s.side}
                        </span>
                        <span className="font-medium">{candles.data?.candles[s.index]?.ts}</span>
                        <span className="ml-auto text-xs text-muted-foreground">{showWhy === idx ? "hide" : "why?"}</span>
                      </button>
                      {showWhy === idx && (
                        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{s.reason}</p>
                      )}
                    </li>
                  );
                })}
                {signals.length === 0 && (
                  <li className="text-sm text-muted-foreground">
                    No signals on the loaded window with current parameters. Widen the parameter ranges or pick a different symbol.
                  </li>
                )}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
