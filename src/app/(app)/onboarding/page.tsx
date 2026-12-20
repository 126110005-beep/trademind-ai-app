"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/client/api";

const RISK_VERSION = "2026-12-01";

export default function OnboardingPage() {
  const router = useRouter();
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await api("/api/onboarding/risk-ack", {
        method: "POST",
        body: { version: RISK_VERSION, acknowledged: true },
      });
      toast.success("You're all set");
      router.push("/dashboard");
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    { title: "Verify email", body: "Demo mode surfaces verification links in-app (no real emails sent)." },
    { title: "Explore markets", body: "Search instruments, read charts with overlays — prices are real NSE data from Yahoo Finance." },
    { title: "Backtest a strategy", body: "The Strategy Lab explains every rule and charges Indian brokerage, STT, GST & stamp duty." },
    { title: "Paper trade", body: "Place orders with explicit confirmation; watch the order state machine and audit trail." },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">Welcome — a short tour before you start</h1>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Sparkles className="h-4 w-4 text-primary" aria-hidden /> What you can do here</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-3 sm:grid-cols-2">
            {steps.map((s, i) => (
              <li key={s.title} className="rounded-lg border bg-secondary/30 p-3 text-sm">
                <span className="font-semibold">{i + 1}. {s.title}</span>
                <p className="mt-1 text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">Tip: press Ctrl/Cmd+K anywhere for the command palette.</p>
        </CardContent>
      </Card>

      <Card className="border-warning/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-warning">
            <ShieldCheck className="h-4 w-4" aria-hidden /> Risk acknowledgement (required)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-warning/90">
            <li>TradeMind AI is a <b>research and education tool</b>. It is not a SEBI-registered investment adviser and gives no personalised advice.</li>
            <li>Market prices and daily candles are <b>real NSE data from Yahoo Finance</b> (may be delayed). Backtests use historical data with known limitations (survivorship bias, regime change) and <b>do not predict future returns</b>.</li>
            <li>Investing in equities involves the <b>risk of losing money</b>. No strategy, indicator or backtest eliminates that risk, and nothing here guarantees returns.</li>
            <li>Paper trading does not replicate real market microstructure (liquidity gaps, partial fills, margin calls).</li>
            <li>Live trading (if ever enabled) requires broker approval, platform opt-in, and your explicit per-order confirmation. Treat SEBI compliance as an external gate.</li>
            <li>Consult a SEBI-registered adviser before making investment decisions. Full text: <Link className="underline" href="/legal/risk-disclosure">Risk disclosure</Link>.</li>
          </ul>
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="mt-1" />
            <span>I have read and understood the risk disclosure, and I accept that TradeMind AI provides research tooling only — not advice.</span>
          </label>
          <Button onClick={submit} disabled={!acknowledged || busy}>
            {busy ? "Saving…" : "Acknowledge & enter TradeMind AI"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
