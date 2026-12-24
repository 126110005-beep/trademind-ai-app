"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { fmtINR, fmtDateTime } from "@/lib/utils";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowDown, ArrowUp } from "lucide-react";

interface PortfolioResp {
  cash: number;
  investedValue: number;
  totalValue: number;
  startingCash: number;
  unrealizedPnl: number;
  realizedPnl: number;
  positions: { id: string; symbol: string; product: string; quantity: number; avgPrice: number; lastPrice: number; invested: number; currentValue: number; unrealizedPnl: number; unrealizedPct: number; realizedPnl: number }[];
  sectorExposure: Record<string, number>;
  openOrders: { id: string; symbol: string; side: string; quantity: number; orderType: string; limitPrice: number | null; status: string; mode: string; createdAt: string }[];
  recentFills: { id: string; symbol: string; side: string; mode: string; qty: number; price: number; at: string }[];
  lastReconciledAt: string | null;
  demoMode: boolean;
}

export default function PortfolioPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["portfolio"],
    queryFn: () => api<PortfolioResp>("/api/portfolio"),
    refetchInterval: 20_000,
  });

  const qc = useQueryClient();
  const cancel = useMutation({
    mutationFn: (orderId: string) =>
      api<{ ok: boolean; filledQty: number; message: string | null }>("/api/orders/cancel", { method: "POST", body: { orderId } }),
    onSuccess: (res) => {
      if (res.ok) toast.success(res.filledQty > 0 ? `Order cancelled. ${res.filledQty} had already filled.` : "Order cancelled");
      else toast.info(res.message || "The order is not cancelled yet. Check its status in a moment.");
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["portfolio"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });

  const sectorTotal = data ? Object.values(data.sectorExposure).reduce((a, b) => a + b, 0) : 0;

  if (isLoading) return <div aria-busy="true" aria-label="Loading portfolio" className="space-y-4"><Skeleton className="h-8 w-40" /><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (isError) return <ErrorState title="Portfolio couldn’t load" description="Your paper account is unchanged. Check your connection and retry." action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} />;
  if (!data) return <EmptyState title="Portfolio data is not available" description="Paper account values will appear here when available." />;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">Portfolio</h1>
        <Badge variant="secondary">Paper account · paper cash</Badge>
        {data?.lastReconciledAt && (
          <span className="ml-auto text-xs text-muted-foreground">
            Last reconciled: {fmtDateTime(data.lastReconciledAt)}
          </span>
        )}
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card><CardContent className="py-4"><p className="metric-label">Total value</p><p className="text-xl font-bold tabular">{fmtINR(data.totalValue)}</p></CardContent></Card>
        <Card><CardContent className="py-4"><p className="metric-label">Cash available</p><p className="text-xl font-bold tabular">{fmtINR(data.cash)}</p></CardContent></Card>
        <Card><CardContent className="py-4"><p className="metric-label">Invested value</p><p className="text-xl font-bold tabular">{fmtINR(data.investedValue)}</p></CardContent></Card>
        <Card><CardContent className="py-4">
          <p className="metric-label">Unrealised / realised P&L</p>
          <div className="mt-1 flex gap-2">
            <PnlBadge value={data.unrealizedPnl} format={(v) => fmtINR(v, true)} className="text-base" />
            <PnlBadge value={data.realizedPnl} format={(v) => fmtINR(v, true)} className="text-base" />
          </div>
        </CardContent></Card>
      </div>

      {/* Positions */}
      <Card>
        <CardHeader><CardTitle className="text-base">Holdings & positions</CardTitle></CardHeader>
        <CardContent className="p-0">
          {(data?.positions.length ?? 0) === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">No open positions. Place a paper order from any instrument page.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Avg cost</TableHead>
                  <TableHead className="text-right">Last</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead className="text-right">Unrealised</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.positions.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.symbol}</TableCell>
                    <TableCell className="text-muted-foreground">{p.product}</TableCell>
                    <TableCell className="text-right tabular">{p.quantity}</TableCell>
                    <TableCell className="text-right tabular">{p.avgPrice.toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular">{p.lastPrice.toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular">{fmtINR(p.currentValue)}</TableCell>
                    <TableCell className="text-right">
                      <PnlBadge value={p.unrealizedPnl} format={(v) => `${fmtINR(v, true)} (${p.unrealizedPct.toFixed(1)}%)`} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Sector exposure */}
        <Card>
          <CardHeader><CardTitle className="text-base">Sector exposure</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {Object.keys(data?.sectorExposure ?? {}).length === 0 ? (
              <p className="text-sm text-muted-foreground">No exposure yet.</p>
            ) : (
              Object.entries(data!.sectorExposure).sort((a, b) => b[1] - a[1]).map(([sector, v]) => (
                <div key={sector}>
                  <div className="flex justify-between text-sm">
                    <span>{sector}</span>
                    <span className="tabular text-muted-foreground">{fmtINR(v)} · {((v / Math.max(sectorTotal, 1)) * 100).toFixed(0)}%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded bg-secondary">
                    <div className="h-1.5 rounded bg-primary" style={{ width: `${(v / Math.max(sectorTotal, 1)) * 100}%` }} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Open orders */}
        <Card>
          <CardHeader><CardTitle className="text-base">Open orders</CardTitle></CardHeader>
          <CardContent>
            {(data?.openOrders.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No open orders.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {data!.openOrders.map((o) => (
                  <li key={o.id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <b>{o.side}</b> {o.quantity} {o.symbol} · {o.orderType}{o.limitPrice ? ` @ ${o.limitPrice}` : ""}
                    </span>
                    <Badge variant="secondary">{o.status}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(o.id)}
                      aria-label={`Cancel ${o.side} ${o.quantity} ${o.symbol}`}
                    >
                      Cancel
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent fills */}
      <Card>
        <CardHeader><CardTitle className="text-base">Recent fills (paper executions)</CardTitle></CardHeader>
        <CardContent className="p-0">
          {(data?.recentFills.length ?? 0) === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">No fills yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead>When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.recentFills.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="font-medium">{f.symbol}</TableCell>
                    <TableCell>
                      <span className={`inline-flex items-center gap-1 font-medium ${f.side === "BUY" ? "text-success" : "text-danger"}`}>
                        {f.side === "BUY" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />}
                        {f.side}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular">{f.qty}</TableCell>
                    <TableCell className="text-right tabular">{f.price.toFixed(2)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmtDateTime(f.at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
