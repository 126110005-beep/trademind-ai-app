"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Brain, ChevronDown, ShieldCheck, TrendingUp } from "lucide-react";
import { PriceChart } from "@/components/charts/price-chart";
import type { Candle } from "@/lib/engine/types";
import { STRATEGIES } from "@/lib/engine/strategies";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const FEATURES = [
  {
    title: "Transparent strategy lab",
    body: "Five fully explained strategies — SMA crossover, RSI mean reversion, Donchian breakout, momentum rotation, Bollinger reversion — each with plain-English logic, tunable parameters and a \"why did it trade?\" view for every signal.",
  },
  {
    title: "Realistic Indian backtesting",
    body: "Brokerage, STT, exchange fees, SEBI fees, GST and stamp duty are modelled per trade, with slippage, train/test splits, walk-forward checks and parameter-sensitivity heatmaps that make overfitting obvious.",
  },
  {
    title: "Paper trading by default",
    body: "A full order pipeline — tickets, confirmations, charges preview, order state machine, audit trail — executes as paper orders on real NSE prices. Live broker orders exist but stay switched off until you deliberately enable them.",
  },
  {
    title: "Risk first, always",
    body: "Kill switch, max order value, exposure and daily-loss limits, duplicate-submission protection and an append-only audit log. Risk disclosures are as prominent as P&L.",
  },
];

const FAQS = [
  {
    q: "Is this real trading?",
    a: "No. TradeMind AI is a research and paper-trading tool. Prices are real NSE/BSE data from Yahoo Finance (may be delayed). Paper orders simulate execution on those prices. Live broker placement requires explicit platform-level and per-order opt-in, and stays off by default.",
  },
  {
    q: "Does it give investment advice?",
    a: "Never. It is a research and learning tool. It does not recommend securities, does not rank strategies by return alone, and shows risk metrics next to every performance number.",
  },
  {
    q: "What does the backtesting cost model include?",
    a: "Brokerage (flat or percentage), STT, exchange transaction charges, SEBI turnover fees, 18% GST on service charges, and stamp duty — with editable rates so you can match your broker's charge sheet.",
  },
  {
    q: "Where does the market data come from?",
    a: "Quotes and daily candles come from Yahoo Finance's public chart API — real NSE/BSE data, free and with no API key — labelled YAHOO_LIVE on every screen. Set DATA_SOURCE=demo for the old simulated dataset, or connect an Upstox account for live trading.",
  },
  {
    q: "Is my data safe?",
    a: "Sessions are HTTP-only and revocable, passwords are bcrypt-hashed, broker tokens are AES-256-GCM encrypted and never logged, every user table is ownership-checked server-side, and you can export or delete all your data from settings.",
  },
];

function HeroChart() {
  const [mounted, setMounted] = useState(false);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [source, setSource] = useState("");
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    setMounted(true);
    let alive = true;
    fetch("/api/candles/RELIANCE?timeframe=1D")
      .then((r) => r.json())
      .then((j: { candles?: Candle[]; source?: string }) => {
        if (!alive) return;
        if (Array.isArray(j.candles)) setCandles(j.candles.slice(-180));
        setSource(j.source ?? "");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!mounted) return <div className="h-[360px] rounded-xl border bg-card shimmer" />;
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="relative rounded-xl border bg-card p-3 shadow-card"
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <div>
          <p className="text-sm font-semibold">RELIANCE · NSE</p>
          <p className="text-xs text-muted-foreground">Real NSE daily prices · Yahoo Finance · may be delayed</p>
        </div>
        <Badge variant={source === "DEMO_SIMULATED" ? "demo" : "success"}>{source || "REAL DATA"}</Badge>
      </div>
      {candles.length > 0 ? (
        <PriceChart candles={candles} height={340} />
      ) : (
        <div className="h-[340px] rounded-lg shimmer" />
      )}
    </motion.div>
  );
}

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-dvh">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
        <div className="container flex h-14 items-center">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Brain className="h-4 w-4" aria-hidden />
            </span>
            TradeMind&nbsp;AI
          </Link>
          <nav className="ml-8 hidden gap-6 text-sm text-muted-foreground md:flex" aria-label="Site">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#pricing" className="hover:text-foreground">Pricing</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
            <Link href="/legal/risk-disclosure" className="hover:text-foreground">Risk disclosure</Link>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
            <Link href="/signup"><Button size="sm">Get started</Button></Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="container grid items-center gap-10 py-16 lg:grid-cols-2 lg:py-24">
        <div>
          <Badge variant="secondary" className="mb-4">
            <ShieldCheck className="h-3 w-3" aria-hidden /> Real NSE data · live trading OFF by default
          </Badge>
          <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
            Research and backtest Indian equities with{" "}
            <span className="text-primary">your eyes open</span>.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">
            TradeMind AI is a transparent research, backtesting and paper-trading workspace for
            NSE/BSE investors. Realistic Indian cost modelling, honest risk metrics, and a paper
            order pipeline — before a single real rupee is at stake.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/signup"><Button size="lg">Start free</Button></Link>
            <Link href="/lab"><Button size="lg" variant="outline">Explore the strategy lab</Button></Link>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            No credit card. No advice. No guaranteed returns — ever.
          </p>
        </div>
        <HeroChart />
      </section>

      {/* Features */}
      <section id="features" className="border-t bg-card/50 py-16">
        <div className="container">
          <h2 className="text-2xl font-bold tracking-tight">Built for careful investors</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-lg border bg-card p-5 shadow-card">
                <h3 className="font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="py-16">
        <div className="container">
          <h2 className="text-2xl font-bold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-5 md:grid-cols-4">
            {[
              ["1", "Sign up & acknowledge risk", "Create an account, verify email, and read the risk acknowledgement before any order pipeline unlocks."],
              ["2", "Explore the markets", "Search 60+ NSE/BSE instruments, study candlestick charts with SMA/EMA/RSI/MACD/Bollinger overlays and key stats."],
              ["3", "Backtest honestly", "Configure a strategy, apply Indian charges and slippage, and read train/test splits + sensitivity heatmaps before trusting anything."],
              ["4", "Paper trade & audit", "Place paper orders with confirmations and limits; every action lands in an append-only audit log."],
            ].map(([n, t, d]) => (
              <li key={n} className="rounded-lg border bg-card p-5 shadow-card">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/15 text-sm font-bold text-primary">{n}</span>
                <h3 className="mt-3 font-semibold">{t}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Strategies strip */}
      <section className="border-t bg-card/50 py-16">
        <div className="container">
          <h2 className="text-2xl font-bold tracking-tight">Five strategies, zero black boxes</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {STRATEGIES.map((s) => (
              <Link
                key={s.id}
                href={`/lab/${s.id}`}
                className="rounded-lg border bg-card p-4 shadow-card transition-shadow hover:shadow-pop"
              >
                <TrendingUp className="h-4 w-4 text-primary" aria-hidden />
                <h3 className="mt-2 text-sm font-semibold">{s.name}</h3>
                <p className="mt-1 text-xs text-muted-foreground">{s.tagline}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing placeholder */}
      <section id="pricing" className="py-16">
        <div className="container">
          <h2 className="text-2xl font-bold tracking-tight">Pricing</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {[
              ["Free", "Free forever", ["Real NSE/BSE market data", "Unlimited backtests", "Paper trading & audit log"]],
              ["Research", "Coming soon", ["Everything in Demo", "Broker market data (Upstox)", "Alerts & PDF reports"]],
              ["Advisory", "Not offered", ["TradeMind AI does not provide investment advice or managed accounts. This tier will not exist."]],
            ].map(([name, price, items]) => (
              <div key={name as string} className={`rounded-lg border bg-card p-5 shadow-card ${name === "Free" ? "ring-1 ring-primary" : ""}`}>
                <h3 className="font-semibold">{name as string}</h3>
                <p className="mt-1 text-2xl font-bold">{price as string}</p>
                <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
                  {(items as string[]).map((i) => (
                    <li key={i} className="flex gap-2"><span aria-hidden>·</span>{i}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t bg-card/50 py-16">
        <div className="container max-w-3xl">
          <h2 className="text-2xl font-bold tracking-tight">Frequently asked questions</h2>
          <div className="mt-6 divide-y divide-border rounded-lg border bg-card">
            {FAQS.map((f, i) => (
              <div key={f.q}>
                <button
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                >
                  <span className="font-medium">{f.q}</span>
                  <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""}`} aria-hidden />
                </button>
                {openFaq === i && <p className="px-5 pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16">
        <div className="container">
          <div className="rounded-xl border bg-primary p-8 text-center text-primary-foreground sm:p-12">
            <h2 className="text-2xl font-bold sm:text-3xl">Test your ideas before you trust them.</h2>
            <p className="mx-auto mt-3 max-w-xl opacity-90">
              Free account, real market data, paper orders — and honest metrics that try to
              talk you out of bad strategies.
            </p>
            <Link href="/signup" className="mt-6 inline-block">
              <Button size="lg" variant="secondary">Create free account</Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Risk disclosure + footer */}
      <footer className="border-t bg-card/50 py-10 text-sm text-muted-foreground">
        <div className="container grid gap-8 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2 font-bold text-foreground">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-primary text-primary-foreground">
                <Brain className="h-3 w-3" aria-hidden />
              </span>
              TradeMind AI
            </div>
            <p className="mt-3 text-xs leading-relaxed">
              Research tool for Indian equities (NSE/BSE). Not a registered investment adviser or
              broker. Market data from Yahoo Finance may be delayed.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-foreground">Legal</h3>
            <ul className="mt-3 space-y-2 text-xs">
              <li><Link href="/legal/risk-disclosure" className="hover:text-foreground">Risk disclosure</Link></li>
              <li><Link href="/legal/terms" className="hover:text-foreground">Terms of use</Link></li>
              <li><Link href="/legal/privacy" className="hover:text-foreground">Privacy</Link></li>
              <li><Link href="/support" className="hover:text-foreground">Support & contact</Link></li>
              <li><Link href="/status" className="hover:text-foreground">System status</Link></li>
            </ul>
          </div>
          <div className="rounded-lg border border-warning/40 bg-warning/10 p-4 text-xs leading-relaxed text-warning">
            <strong>Risk disclosure:</strong> investing in equities involves substantial risk of
            loss. Past performance — real or backtested — does not predict future results.
            TradeMind AI shows real (possibly delayed) market and historical data for education and research only.
            Consult a SEBI-registered adviser before investing. SEBI/broker compliance review is
            an external prerequisite for any live-trading use.
          </div>
        </div>
        <p className="container mt-8 text-xs">© 2026 TradeMind AI. Original work — not affiliated with any broker or trading platform.</p>
      </footer>
    </div>
  );
}
