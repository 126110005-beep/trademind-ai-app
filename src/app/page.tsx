"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring } from "framer-motion";
import { ChevronDown, Menu, X } from "lucide-react";
import { PriceChart } from "@/components/charts/price-chart";
import type { Candle } from "@/lib/engine/types";
import { STRATEGIES } from "@/lib/engine/strategies";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ArrowRightIcon, ArrowUpRightIcon, BacktestIcon, Brand, CheckCircleIcon, LayersIcon,
  LogoMark, PlayIcon, PulseIcon, ShieldIcon, SparkIcon, StrategyGlyph, StrategyIcon,
} from "@/components/brand";

const FEATURES = [
  { tag: "Strategy Lab", icon: StrategyIcon, span: "lg:col-span-4",
    title: "Transparent strategy lab",
    body: "Five fully explained strategies — SMA crossover, RSI mean reversion, Donchian breakout, momentum rotation and Bollinger reversion. Each one has plain-English rules, tunable parameters and a “why did it trade?” view for every signal." },
  { tag: "Indian cost model", icon: BacktestIcon, span: "lg:col-span-2",
    title: "Realistic Indian backtesting",
    body: "Brokerage, STT, exchange fees, SEBI fees, GST and stamp duty are modelled per trade, with slippage, train/test splits, walk-forward checks and sensitivity heatmaps." },
  { tag: "Paper first", icon: LayersIcon, span: "lg:col-span-2",
    title: "Paper trading by default",
    body: "Tickets, confirmations, charges preview, an order state machine and an audit trail. Orders execute on real NSE prices as paper trades. Live broker orders stay off until you enable them." },
  { tag: "Risk guardrails", icon: ShieldIcon, span: "lg:col-span-4",
    title: "Risk first, always",
    body: "A kill switch, max order value, exposure and daily-loss limits, duplicate-submission protection and an append-only audit log. Risk disclosures are as prominent as P&L." },
];

const FAQS = [
  { q: "Is this real trading?", a: "No. TradeMind AI is a research and paper-trading tool. Prices are real NSE/BSE data from Yahoo Finance and may be delayed. Paper orders simulate execution. Live placement needs platform and per-order opt-in, and is off by default." },
  { q: "Does it give investment advice?", a: "Never. It is a research and learning tool. It does not recommend securities, does not rank strategies by return alone, and shows risk metrics next to every performance number." },
  { q: "What does the backtesting cost model include?", a: "Brokerage, STT, exchange transaction charges, SEBI turnover fees, 18% GST on service charges and stamp duty — with editable rates so you can match your broker’s charge sheet." },
  { q: "Where does the market data come from?", a: "Quotes and daily candles come from Yahoo Finance’s public chart API. Every screen labels the source. You can set DATA_SOURCE=demo or connect Upstox for live trading." },
  { q: "Is my data safe?", a: "Sessions are HTTP-only and revocable. Passwords are bcrypt-hashed. Broker tokens are AES-256-GCM encrypted and never logged. You can export or delete your data from settings." },
];

const STEPS = [
  { n: "01", icon: CheckCircleIcon, t: "Sign up & acknowledge risk", d: "Create an account, verify your email and read the risk acknowledgement before the order pipeline unlocks." },
  { n: "02", icon: PulseIcon, t: "Explore the markets", d: "Search 60+ NSE/BSE instruments and study candlestick charts with SMA, EMA, RSI, MACD and Bollinger overlays." },
  { n: "03", icon: BacktestIcon, t: "Backtest honestly", d: "Apply Indian charges and slippage, then read train/test splits and sensitivity heatmaps before trusting a result." },
  { n: "04", icon: ShieldIcon, t: "Paper trade & audit", d: "Place paper orders with confirmations and limits. Every action lands in an append-only audit log." },
];

const PRICING = [
  { name: "Free", price: "₹0", note: "Free forever", items: ["Real NSE/BSE market data", "Unlimited backtests", "Paper trading & audit log"], highlight: true },
  { name: "Research", price: "Soon", note: "Coming soon", items: ["Everything in Free", "Broker market data (Upstox)", "Alerts & PDF reports"], highlight: false },
  { name: "Advisory", price: "Never", note: "Not offered", items: ["TradeMind AI does not give investment advice or manage accounts.", "This tier will not exist."], highlight: false },
];

function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 6 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-70px" }}
      transition={{ duration: 0.24, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

type TickerItem = { symbol: string; name: string; lastPrice?: number; changePct?: number };

function Ticker() {
  const [items, setItems] = useState<TickerItem[]>([]);
  const [feedState, setFeedState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    setFeedState("loading");
    fetch("/api/market/indices")
      .then((r) => {
        if (!r.ok) throw new Error("Market indices request failed");
        return r.json();
      })
      .then((j: { indices?: { symbol: string; name: string; lastPrice: number; changePct: number }[] }) => {
        if (!alive) return;
        if (!Array.isArray(j.indices) || j.indices.length === 0) {
          setFeedState("error");
          return;
        }
        setItems(j.indices);
        setFeedState("ready");
      })
      .catch(() => {
        if (alive) setFeedState("error");
      });
    return () => { alive = false; };
  }, [retry]);
  if (feedState === "error") {
    return <div role="alert" className="flex items-center justify-center gap-3 border-y border-border py-3 text-sm text-muted-foreground">
      <span>Market snapshot unavailable.</span>
      <button type="button" className={buttonVariants({ variant: "outline", size: "sm" })} onClick={() => setRetry((value) => value + 1)}>Retry</button>
    </div>;
  }
  if (feedState === "loading") {
    return <p role="status" className="border-y border-border py-3 text-center text-sm text-muted-foreground">Loading market snapshot…</p>;
  }
  return (
    <div className="overflow-x-auto border-y border-border bg-card/40 py-3">
      <div className="container flex min-w-max items-center justify-between gap-8 whitespace-nowrap px-4">
        {items.map((it) => (
          <div key={it.symbol} className="flex items-center gap-2.5 text-sm">
            <span className="font-semibold tracking-wide text-slate-200">{it.symbol}</span>
            {it.lastPrice !== undefined && (
              <>
                <span className="tabular text-slate-400">{it.lastPrice.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</span>
                <span className={cn("tabular font-semibold", (it.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400")}>
                  {(it.changePct ?? 0) >= 0 ? "▲" : "▼"} {Math.abs(it.changePct ?? 0).toFixed(2)}%
                </span>
              </>
            )}
            <span className="ml-6 h-1 w-1 rounded-full bg-slate-600" />
          </div>
        ))}
      </div>
    </div>
  );
}

function HeroChart() {
  const [mounted, setMounted] = useState(false);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [source, setSource] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    setMounted(true);
    let alive = true;
    setLoadState("loading");
    fetch("/api/candles/RELIANCE?timeframe=1D")
      .then((r) => {
        if (!r.ok) throw new Error("Market history request failed");
        return r.json();
      })
      .then((j: { candles?: Candle[]; source?: string }) => {
        if (!alive) return;
        if (!Array.isArray(j.candles) || j.candles.length === 0) {
          setCandles([]);
          setLoadState("ready");
          return;
        }
        setCandles(j.candles.slice(-180));
        setSource(j.source ?? "");
        setLoadState("ready");
      })
      .catch(() => {
        if (alive) setLoadState("error");
      });
    return () => { alive = false; };
  }, [retry]);

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const change = last && prev ? ((last.close - prev.close) / prev.close) * 100 : 0;

  return (
    <motion.div
      className="relative min-w-0 max-w-full"
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, delay: 0.1 }}
    >
      <div className="glass-strong relative min-w-0 overflow-hidden rounded-xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground">R</span>
            <div>
              <p className="text-sm font-semibold text-white">RELIANCE <span className="font-normal text-slate-500">· NSE</span></p>
              <p className="text-[11px] text-slate-400">Real daily prices · Yahoo Finance · may be delayed</p>
            </div>
          </div>
          <span className={cn("items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium sm:inline-flex", loadState === "error" ? "border-danger/25 bg-danger/10 text-danger" : "border-success/25 bg-success/10 text-success")}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {source || (loadState === "loading" ? "Loading source…" : loadState === "error" ? "Unavailable" : "Source not reported")}
          </span>
        </div>

        {!mounted || loadState === "loading" ? (
          <div className="h-[300px] rounded-lg shimmer" aria-label="Loading market chart" />
        ) : loadState === "error" ? (
          <div role="alert" className="flex h-[300px] flex-col items-center justify-center gap-3 rounded-lg border border-danger/25 bg-danger/5 px-5 text-center">
            <p className="font-semibold">Market history unavailable</p>
            <p className="text-sm text-muted-foreground">Check the data source and retry.</p>
            <button type="button" className={buttonVariants({ variant: "outline", size: "sm" })} onClick={() => setRetry((value) => value + 1)}>Retry</button>
          </div>
        ) : candles.length === 0 ? (
          <div role="status" className="flex h-[300px] items-center justify-center rounded-lg border border-dashed border-border px-5 text-center text-sm text-muted-foreground">
            No recent price history is available for this instrument.
          </div>
        ) : (
          <>
            {last && (
              <div className="mb-2 flex items-end justify-between gap-3 px-1">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Last close</p>
                  <p className="tabular text-2xl font-bold tracking-tight text-white">₹{last.close.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
                <span className={cn("tabular rounded-lg px-2 py-1 text-xs font-bold", change >= 0 ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300")}>
                  {change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)}%
                </span>
              </div>
            )}
            <PriceChart candles={candles} height={300} />
          </>
        )}
        {loadState === "ready" && candles.length > 0 && (
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
            {[[String(candles.length), "daily bars"], ["Daily", "timeframe"], [source || "Not reported", "data source"]].map(([a, b]) => (
              <div key={b}><p className="text-xs font-semibold text-slate-200">{a}</p><p className="text-[10px] text-slate-500">{b}</p></div>
            ))}
          </div>
        )}
      </div>

    </motion.div>
  );
}

function FeatureVisual({ i }: { i: number }) {
  if (i === 0) {
    return (
      <div className="rounded-2xl border border-white/[0.07] bg-black/25 p-4">
        <StrategyGlyph id="sma_crossover" className="h-16" />
        <div className="mt-3 grid gap-2">
          <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2 text-xs"><span className="text-slate-400">Fast SMA crosses slow SMA</span><span className="rounded-md bg-emerald-400/10 px-2 py-0.5 font-semibold text-emerald-300">BUY next open</span></div>
          <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-slate-400"><SparkIcon className="h-3.5 w-3.5 text-primary" aria-hidden /> Every signal shows its reason in plain English.</div>
        </div>
      </div>
    );
  }
  if (i === 1) {
    return (
      <div className="grid gap-2.5 rounded-lg border border-border bg-background/70 p-4">
        {["Brokerage", "STT", "Exchange fees", "GST", "Stamp duty"].map((label) => (
          <div key={label} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-400">{label}</span>
            <span className="text-slate-200">Calculated per order</span>
          </div>
        ))}
        <p className="text-[10px] text-slate-500">Exact charges depend on order details and rates</p>
      </div>
    );
  }
  if (i === 2) {
    return (
      <div className="rounded-2xl border border-white/[0.07] bg-black/25 p-4 text-xs">
        <div className="flex items-center justify-between"><span className="font-semibold text-white">RELIANCE</span><span className="rounded-md bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">PAPER · EXAMPLE</span></div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[["Side", "BUY"], ["Qty", "—"], ["Type", "MARKET"]].map(([a, b]) => <div key={a} className="rounded-xl bg-white/[0.04] px-2 py-2"><p className="text-[9px] uppercase tracking-wider text-slate-500">{a}</p><p className="mt-0.5 font-semibold text-slate-200">{b}</p></div>)}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-300"><CheckCircleIcon className="h-3.5 w-3.5" /> Confirmation required before submit</p>
      </div>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {[["Kill switch", "Stops all buying and automation"], ["Max order value", "Caps order size in rupees"], ["Daily loss limit", "Stops trading after a bad day"], ["Audit trail", "Append-only record of actions"]].map(([a, b]) => (
        <div key={a} className="flex items-start gap-2.5 rounded-xl border border-white/[0.07] bg-black/20 p-3">
          <ShieldIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div><p className="text-xs font-semibold text-slate-200">{a}</p><p className="text-[11px] text-slate-500">{b}</p></div>
        </div>
      ))}
    </div>
  );
}

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [menu, setMenu] = useState(false);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 28, restDelta: 0.001 });
  const hover = reduce ? undefined : { y: -2 };

  return (
    <div className="landing-dark dark relative min-h-dvh overflow-x-hidden">
      <motion.div style={{ scaleX: progress }} className="fixed inset-x-0 top-0 z-[70] h-[2px] origin-left bg-primary" />
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-foreground">
        Skip to content
      </a>

      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-border bg-background">
        <div className="container flex h-16 items-center gap-6">
          <Link href="/" className="shrink-0 text-white" aria-label="TradeMind AI home"><Brand /></Link>
          <nav className="hidden items-center gap-7 text-sm text-muted-foreground lg:flex" aria-label="Site">
            {[["Features", "#features"], ["How it works", "#how"], ["Strategies", "#strategies"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([label, href]) => (
              <a key={href} href={href} className="relative py-1 transition-colors hover:text-foreground">{label}</a>
            ))}
            <Link href="/legal/risk-disclosure" className="transition-colors hover:text-foreground">Risk disclosure</Link>
          </nav>
          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>Sign in</Link>
            <Link href="/signup" className={buttonVariants({ size: "sm", className: "px-4" })}>Get started <ArrowUpRightIcon className="h-3.5 w-3.5" /></Link>
          </div>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-lg border border-border text-foreground sm:hidden" onClick={() => setMenu(!menu)} aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu}>
            {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        <AnimatePresence>
          {menu && (
            <motion.nav initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduce ? { opacity: 1 } : { height: 0, opacity: 0 }} transition={{ duration: reduce ? 0 : 0.16 }} className="overflow-hidden border-t border-border bg-card sm:hidden" aria-label="Mobile menu">
              <div className="container grid gap-1 py-3 text-sm">
                {[["Features", "#features"], ["How it works", "#how"], ["Strategies", "#strategies"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([label, href]) => (
                  <a key={href} href={href} onClick={() => setMenu(false)} className="flex min-h-11 items-center rounded-md px-3 py-2.5 text-foreground hover:bg-secondary">{label}</a>
                ))}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Link href="/login" onClick={() => setMenu(false)} className={buttonVariants({ variant: "outline", size: "sm" })}>Sign in</Link>
                  <Link href="/signup" onClick={() => setMenu(false)} className={buttonVariants({ size: "sm" })}>Get started</Link>
                </div>
              </div>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main id="main-content">
      {/* Hero */}
      <section className="relative overflow-hidden pb-16 pt-12 sm:pb-20 sm:pt-16 lg:pb-24 lg:pt-20">
        <div className="container relative grid min-w-0 items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
          <motion.div className="min-w-0" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
            <span className="inline-flex max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-primary/10 text-primary"><ShieldIcon className="h-3 w-3" /></span>
              Real NSE data · live trading OFF by default
            </span>
            <h1 className="mt-6 w-full max-w-[14ch] text-[clamp(2.4rem,8vw,4.1rem)] font-semibold leading-[1.06] tracking-[-0.035em] text-foreground">
              Research and backtest Indian equities with{" "}
              <span className="text-primary">your eyes open.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              TradeMind AI is a transparent research, backtesting and paper-trading workspace for NSE/BSE investors. Realistic Indian cost modelling, honest risk metrics and a paper order pipeline — before a single real rupee is at stake.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className={buttonVariants({ size: "lg", className: "group" })}>Start free <ArrowRightIcon className="transition-transform group-hover:translate-x-0.5" /></Link>
              <Link href="/lab" className={buttonVariants({ size: "lg", variant: "outline", className: "group" })}><PlayIcon className="h-4 w-4" /> Explore the strategy lab</Link>
            </div>
            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><CheckCircleIcon className="h-3.5 w-3.5 text-success" /> No credit card</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircleIcon className="h-3.5 w-3.5 text-success" /> No advice</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircleIcon className="h-3.5 w-3.5 text-success" /> No guaranteed returns</span>
            </p>
            <div className="mt-8 grid max-w-lg grid-cols-3 gap-3 border-t border-border pt-5">
              {[["5", "explained strategies"], ["NSE + BSE", "market coverage"], ["₹0", "to start researching"]].map(([a, b]) => (
                <div key={b} className="min-w-0"><p className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">{a}</p><p className="mt-0.5 text-xs text-muted-foreground">{b}</p></div>
              ))}
            </div>
          </motion.div>
          <div className="min-w-0 w-full"><HeroChart /></div>
        </div>
      </section>

      <Ticker />

      {/* Features */}
      <section id="features" className="relative py-24 sm:py-28">
        <div className="container">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-semibold text-primary">Everything you need</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Built for careful investors</h2>
            <p className="mt-4 text-slate-400">Institutional-grade tooling, without the black boxes. Every number comes with context and every order comes with a guardrail.</p>
          </Reveal>
          <div className="mt-12 grid gap-5 lg:grid-cols-6">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <Reveal key={f.title} delay={i * 0.07} className={f.span}>
                  <motion.article whileHover={hover} transition={{ duration: 0.15 }} className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card p-6 transition-colors hover:border-primary/40 sm:p-7">
                    <div className="relative flex items-center justify-between">
                      <span className="grid h-11 w-11 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
                      <span className="rounded-md border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{f.tag}</span>
                    </div>
                    <h3 className="relative mt-5 text-xl font-semibold tracking-tight text-white">{f.title}</h3>
                    <p className="relative mt-2.5 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
                    <div className="relative mt-auto pt-6"><FeatureVisual i={i} /></div>
                  </motion.article>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="relative border-y border-border bg-card/40 py-16 sm:py-20">
        <div className="container">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">How it works</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">From idea to honest answer in four steps</h2>
          </Reveal>
          <div className="relative mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            <div className="pointer-events-none absolute left-[12%] right-[12%] top-10 hidden h-px bg-border lg:block" />
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              return (
                <Reveal key={s.n} delay={i * 0.08}>
                  <div className="group relative h-full rounded-xl border border-border bg-card p-6 transition-colors hover:border-primary/40">
                    <div className="flex items-center justify-between">
                      <span className="relative grid h-12 w-12 place-items-center rounded-lg border border-primary/25 bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
                      <span className="tabular text-xs font-semibold text-muted-foreground">{s.n}</span>
                    </div>
                    <h3 className="mt-5 font-semibold text-white">{s.t}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.d}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Strategies */}
      <section id="strategies" className="relative py-16 sm:py-20">
        <div className="container relative">
          <Reveal className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-teal-300">Strategy lab</span>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Five strategies, zero black boxes</h2>
              <p className="mt-4 text-muted-foreground">Open any strategy to see its rules, tune its parameters and read the reasoning behind each trade.</p>
            </div>
            <Link href="/lab" className="group inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary hover:underline">Open the lab <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></Link>
          </Reveal>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {STRATEGIES.map((s, i) => (
              <Reveal key={s.id} delay={i * 0.06}>
                <Link href={`/lab/${s.id}`} className="group flex h-full flex-col rounded-xl border border-border bg-card p-5 transition-[border-color,background-color] duration-150 hover:border-primary/40 hover:bg-accent/30">
                  <div className="overflow-hidden rounded-lg border border-border bg-background p-2"><StrategyGlyph id={s.id} /></div>
                  <h3 className="mt-4 text-sm font-semibold leading-snug text-white">{s.name}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{s.tagline}</p>
                  <span className="mt-auto flex items-center gap-1.5 pt-5 text-xs font-semibold text-primary">Configure & backtest <ArrowUpRightIcon className="h-3 w-3 transition-transform group-hover:translate-x-0.5" /></span>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="relative border-y border-border bg-card/40 py-16 sm:py-20">
        <div className="container">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-semibold text-primary">Pricing</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Free to start. Honest about what comes next.</h2>
          </Reveal>
          <div className="mx-auto mt-12 grid max-w-5xl gap-5 md:grid-cols-3">
            {PRICING.map((p, i) => (
              <Reveal key={p.name} delay={i * 0.08} className="h-full">
                <div className={cn("relative flex h-full flex-col rounded-xl p-7", p.highlight ? "border border-primary/40 bg-card shadow-sm" : "border border-border bg-card")}>
                  {p.highlight && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-md bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">Start here</span>}
                  <p className="text-sm font-semibold text-slate-200">{p.name}</p>
                  <p className="mt-3 text-4xl font-bold tracking-tight text-white">{p.price}</p>
                  <p className="mt-1 text-xs text-slate-500">{p.note}</p>
                  <ul className="mt-6 grid gap-3 text-sm text-slate-300">
                    {p.items.map((item) => <li key={item} className="flex gap-2.5">                    <CheckCircleIcon className={cn("mt-0.5 h-4 w-4 shrink-0", p.highlight ? "text-primary" : "text-muted-foreground")} /><span>{item}</span></li>)}
                  </ul>
                  {p.highlight && <Link href="/signup" className={buttonVariants({ className: "shine mt-8 w-full" })}>Start free <ArrowRightIcon /></Link>}
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-24 sm:py-28">
        <div className="container max-w-3xl">
          <Reveal className="text-center">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">FAQ</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Questions, answered plainly</h2>
          </Reveal>
          <div className="mt-10 grid gap-3">
            {FAQS.map((f, i) => {
              const open = openFaq === i;
              return (
                <Reveal key={f.q} delay={i * 0.04}>
                  <div className={cn("overflow-hidden rounded-xl border transition-colors", open ? "border-primary/40 bg-card" : "border-border bg-card hover:border-primary/30")}>
                    <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6" onClick={() => setOpenFaq(open ? null : i)} aria-expanded={open}>
                      <span className="text-sm font-semibold text-white sm:text-[15px]">{f.q}</span>
                      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border transition-transform duration-150", open && "rotate-180 border-primary/30 bg-primary/10 text-primary")}><ChevronDown className="h-4 w-4" aria-hidden /></span>
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
                          <p className="px-5 pb-5 text-sm leading-relaxed text-muted-foreground sm:px-6">{f.a}</p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="pb-24 sm:pb-28">
        <div className="container">
          <Reveal>
            <div className="relative overflow-hidden rounded-xl border border-primary/30 bg-card px-6 py-12 text-center sm:px-12 sm:py-16">
              <div className="relative mx-auto max-w-2xl">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-white/10 text-white backdrop-blur"><LogoMark className="h-8 w-8" /></span>
                <h2 className="mt-5 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Test your ideas before you trust them.</h2>
                <p className="mx-auto mt-4 max-w-xl text-slate-300">Free account, real market data, paper orders — and honest metrics that try to talk you out of bad strategies.</p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                  <Link href="/signup" className={buttonVariants({ size: "lg" })}>Create free account <ArrowRightIcon /></Link>
                  <Link href="/login" className={buttonVariants({ size: "lg", variant: "outline" })}>Sign in</Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Footer */}
      </main>

      <footer className="border-t border-border bg-card/40 pb-10 pt-12 text-sm text-muted-foreground">
        <div className="container grid gap-10 md:grid-cols-[1.3fr_0.7fr_0.7fr_1.4fr]">
          <div>
            <Link href="/" className="inline-flex text-white"><Brand /></Link>
            <p className="mt-4 max-w-xs text-xs leading-relaxed text-slate-500">Research tool for Indian equities (NSE/BSE). Not a registered investment adviser or broker. Market data from Yahoo Finance may be delayed.</p>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">Product</h3>
            <ul className="mt-4 grid gap-2.5 text-xs">
              <li><a href="#features" className="hover:text-white">Features</a></li>
              <li><a href="#how" className="hover:text-white">How it works</a></li>
              <li><Link href="/lab" className="hover:text-white">Strategy lab</Link></li>
              <li><Link href="/markets" className="hover:text-white">Markets</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">Legal</h3>
            <ul className="mt-4 grid gap-2.5 text-xs">
              <li><Link href="/legal/risk-disclosure" className="hover:text-white">Risk disclosure</Link></li>
              <li><Link href="/legal/terms" className="hover:text-white">Terms of use</Link></li>
              <li><Link href="/legal/privacy" className="hover:text-white">Privacy</Link></li>
              <li><Link href="/support" className="hover:text-white">Support & contact</Link></li>
              <li><Link href="/status" className="hover:text-white">System status</Link></li>
            </ul>
          </div>
          <div className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-4 text-xs leading-relaxed text-amber-200/90">
            <strong className="font-semibold text-amber-200">Risk disclosure:</strong> investing in equities involves substantial risk of loss. Past performance — real or backtested — does not predict future results. TradeMind AI shows real (possibly delayed) data for education and research only. Consult a SEBI-registered adviser before investing. SEBI/broker compliance review is an external prerequisite for any live-trading use.
          </div>
        </div>
        <div className="container mt-10 flex flex-col items-center justify-between gap-3 border-t border-white/[0.06] pt-6 text-xs text-slate-600 sm:flex-row">
          <p>© 2026 TradeMind AI. Original work — not affiliated with any broker or trading platform.</p>
          <p className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Built for NSE & BSE investors</p>
        </div>
      </footer>
    </div>
  );
}
