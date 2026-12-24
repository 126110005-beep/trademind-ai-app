"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AlertKind, AlertStatus } from "@/lib/db-types";

interface AlertsResp {
  alerts: { id: string; symbol: string; kind: AlertKind; threshold: number; status: AlertStatus; triggeredAt: string | null; triggeredValue: number | null; lastCheckedAt: string | null }[];
  notifications: { id: string; title: string; body: string; read: boolean; createdAt: string }[];
  unread: number;
}

const KINDS = [
  ["PRICE_ABOVE", "Price rises above"],
  ["PRICE_BELOW", "Price falls below"],
  ["RSI_ABOVE", "RSI(14) rises above"],
  ["RSI_BELOW", "RSI(14) falls below"],
  ["SMA200_CROSS_ABOVE", "Price crosses above 200-day average"],
  ["SMA200_CROSS_BELOW", "Price crosses below 200-day average"],
  ["HIGH_52W_BREAKOUT", "Price breaks prior 52-week high"],
] as const;

type AlertKindValue = (typeof KINDS)[number][0];

function kindNeedsThreshold(kind: string): boolean {
  return kind === "PRICE_ABOVE" || kind === "PRICE_BELOW" || kind === "RSI_ABOVE" || kind === "RSI_BELOW";
}

export default function AlertsPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["alerts"], queryFn: () => api<AlertsResp>("/api/alerts"), refetchInterval: 15_000 });

  const [symbol, setSymbol] = useState("");
  const [kind, setKind] = useState<AlertKindValue>("PRICE_ABOVE");
  const [threshold, setThreshold] = useState("");
  const needsThreshold = kindNeedsThreshold(kind);

  const create = useMutation({
    mutationFn: () =>
      api("/api/alerts", {
        method: "POST",
        body: { symbol: symbol.trim().toUpperCase(), kind, threshold: needsThreshold ? Number(threshold) : 0 },
      }),
    onSuccess: () => {
      toast.success("Alert created");
      setSymbol("");
      setThreshold("");
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => api(`/api/alerts/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });

  const markRead = useMutation({
    mutationFn: () => api("/api/notifications/read", { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">Alerts & notifications</h1>
        <Badge variant="secondary">Checked against real market data</Badge>
        {data && data.unread > 0 && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => markRead.mutate()}>
            Mark all read ({data.unread})
          </Button>
        )}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Create alert</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          <div className="grid gap-1.5">
            <Label htmlFor="al-symbol">Symbol</Label>
            <Input id="al-symbol" name="symbol" autoComplete="off" placeholder="e.g. INFY" value={symbol} onChange={(e) => setSymbol(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="al-kind">Condition</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as AlertKindValue)}>
              <SelectTrigger id="al-kind"><SelectValue /></SelectTrigger>
              <SelectContent>
                {KINDS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="al-threshold">Threshold{needsThreshold ? "" : " (not needed)"}</Label>
            <Input
              id="al-threshold"
              name="threshold"
              type="number"
              step="0.05"
              autoComplete="off"
              disabled={!needsThreshold}
              placeholder={needsThreshold ? "" : "No threshold"}
              value={needsThreshold ? threshold : ""}
              onChange={(e) => setThreshold(e.target.value)}
            />
          </div>
          <div className="flex items-end">
            <Button className="w-full" disabled={!symbol.trim() || (needsThreshold && !threshold) || create.isPending} onClick={() => create.mutate()}>
              <Bell className="h-4 w-4" aria-hidden /> {create.isPending ? "Creating…" : "Create"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-4">
            Alert evaluation runs on the cron tick (daily on the Vercel Hobby plan) against real NSE
            quotes (Yahoo Finance, may be delayed). RSI uses 14-day closes; 200-day average and 52-week-high
            alerts use daily closes and need no threshold. Triggered alerts also go to your email and
            Telegram if you set them up in Settings → Alert channels.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Active & past alerts</CardTitle></CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <Skeleton className="m-4 h-32" />
          ) : isError ? (
            <ErrorState title="Alerts couldn’t load" description="Your alerts are unchanged. Retry to refresh them." action={<Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>} />
          ) : (data?.alerts.length ?? 0) === 0 ? (
            <EmptyState icon={<BellRing className="h-6 w-6" />} title="No alerts yet" description="Create one above — for example RSI(14) below 30 on a watchlist name." />
          ) : (
            <ul className="divide-y">
              {data!.alerts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium">
                      {a.symbol} — {KINDS.find(([v]) => v === a.kind)?.[1] ?? a.kind}{" "}
                      {kindNeedsThreshold(a.kind) && <b className="tabular">{a.threshold}</b>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.status === "TRIGGERED"
                        ? `Triggered at ${a.triggeredValue?.toFixed(2)} · ${fmtDateTime(a.triggeredAt)}`
                        : a.lastCheckedAt
                          ? `Last checked ${fmtDateTime(a.lastCheckedAt)}`
                          : "Not checked yet"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={a.status === "ACTIVE" ? "success" : a.status === "TRIGGERED" ? "warning" : "secondary"}>{a.status}</Badge>
                    <button
                      className="rounded p-1.5 text-muted-foreground hover:text-danger"
                      onClick={() => cancel.mutate(a.id)}
                      aria-label="Cancel alert"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Notifications</CardTitle></CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-20 w-full" />
          ) : isError ? (
            <ErrorState title="Notifications couldn’t load" description="Retry to check for new messages." action={<Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>} />
          ) : (data?.notifications.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {data!.notifications.map((n) => (
                <li key={n.id} className={`rounded-md border p-3 text-sm ${n.read ? "opacity-60" : "border-primary/40 bg-primary/5"}`}>
                  <p className="font-medium">{n.title}</p>
                  <p className="text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">{fmtDateTime(n.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
