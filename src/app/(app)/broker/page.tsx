"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, Link2Off, Lock, RefreshCw } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, Skeleton } from "@/components/ui/states";

interface BrokerResp {
  demoMode: boolean;
  connection: { broker: string; status: string; expiresAt: string | null; lastConnectedAt: string | null } | null;
  upstoxConfigured: boolean;
  authorizeUrl: string | null;
  permissions: string[];
  tokenPolicy: string;
}

export default function BrokerPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["broker"], queryFn: () => api<BrokerResp>("/api/broker") });

  const startAuth = useMutation({
    mutationFn: () => api<{ demo?: boolean; authorizeUrl?: string; message?: string }>("/api/broker/upstox/authorize", { method: "POST" }),
    onSuccess: (res) => {
      if (res.authorizeUrl) {
        window.location.href = res.authorizeUrl;
      } else if (res.demo) {
        toast.info(res.message, { duration: 10000 });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const revoke = useMutation({
    mutationFn: () => api("/api/broker/revoke", { method: "POST" }),
    onSuccess: () => {
      toast.success("Broker connection revoked — stored token destroyed");
      qc.invalidateQueries({ queryKey: ["broker"] });
    },
  });

  if (isLoading) return <div aria-busy="true" aria-label="Loading broker connection" className="mx-auto max-w-3xl space-y-4"><Skeleton className="h-8 w-52" /><Skeleton className="h-56 w-full" /></div>;
  if (isError || !data) return <div className="mx-auto max-w-3xl py-10"><ErrorState title="Broker connection details couldn’t load" description="No broker setting was changed. Retry to check the connection." action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} /></div>;

  const status = data?.connection?.status ?? "NOT_CONNECTED";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">Broker connection</h1>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Status</CardTitle>
          <Badge variant={status === "CONNECTED" ? "success" : status === "REVOKED" || status === "EXPIRED" ? "warning" : "secondary"}>
            {status.replace("_", " ")}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <KeyRound className="h-4 w-4" aria-hidden />
            Broker: <b className="text-foreground">{data?.connection?.broker ?? "Upstox (not connected)"}</b>
            {data?.connection?.expiresAt && <> · token expires {fmtDateTime(data.connection.expiresAt)}</>}
          </div>

          <div className="rounded-md border bg-secondary/40 p-3 text-sm">
            <p className="font-medium">What the app can do once connected</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
              {(data?.permissions ?? []).map((p) => <li key={p}>{p}</li>)}
            </ul>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            <Lock className="mb-0.5 inline h-3 w-3" aria-hidden /> {data?.tokenPolicy}
          </p>

          {data?.demoMode ? (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
              <b>Paper mode:</b> no real broker connection exists. Orders execute on the paper
              broker against real market prices (Yahoo Finance) — the full order pipeline, state
              machine and audit trail are identical, but no real order reaches an exchange. To enable Upstox: set <code>UPSTOX_CLIENT_ID</code>,{" "}
              <code>UPSTOX_CLIENT_SECRET</code>, <code>UPSTOX_REDIRECT_URI</code> in .env and set{" "}
              <code>LIVE_TRADING_ENABLED=true</code> (plus per-user opt-in) — see DEPLOY.md.
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => startAuth.mutate()} disabled={startAuth.isPending}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              {status === "CONNECTED" ? "Reconnect (daily token expiry)" : "Connect Upstox"}
            </Button>
            {status !== "NOT_CONNECTED" && (
              <Button variant="outline" onClick={() => revoke.mutate()} disabled={revoke.isPending}>
                <Link2Off className="h-4 w-4" aria-hidden /> Revoke access
              </Button>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Upstox access tokens expire daily around 3:30 AM IST. The app marks the connection
            EXPIRED and asks you to reconnect — it never stores your broker password.
          </p>
        </CardContent>
      </Card>

      <Card className="border-warning/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-warning">Live-trading gate checklist</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {[
              ["LIVE_TRADING_ENABLED=true in .env (platform master switch)", false],
              ["Per-order explicit confirmation in the ticket UI", true],
              ["Risk limits + kill switch configured and understood", true],
              ["Broker app approval + API subscription active", false],
              ["SEBI/algo-trading compliance reviewed for your situation", false],
            ].map(([label, done]) => (
              <li key={label as string} className="flex items-start gap-2">
                {done ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" aria-hidden />
                ) : (
                  <span className="mt-0.5 grid h-4 w-4 place-items-center rounded border border-dashed text-[10px] text-muted-foreground" aria-hidden>?</span>
                )}
                <span className={done ? "" : "text-muted-foreground"}>{label as string}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            Live orders stay blocked until every platform-side gate is green. Even then, each order
            requires its own explicit confirmation and is restricted to LIMIT orders.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
