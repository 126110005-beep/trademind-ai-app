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
  { tag: "Strategy Lab", icon: StrategyIcon, span: "lg:col-span-4", tone: "from-indigo-500 to-violet-500",
    title: "Transparent strategy lab",
    body: "Five fully explained strategies — SMA crossover, RSI mean reversion, Donchian breakout, momentum rotation and Bollinger reversion. Each one has plain-English rules, tunable parameters and a “why did it trade?” view for every signal." },
  { tag: "Indian cost model", icon: BacktestIcon, span: "lg:col-span-2", tone: "from-sky-500 to-cyan-400",
    title: "Realistic Indian backtesting",
    body: "Brokerage, STT, exchange fees, SEBI fees, GST and stamp duty are modelled per trade, with slippage, train/test splits, walk-forward checks and sensitivity heatmaps." },
  { tag: "Paper first", icon: LayersIcon, span: "lg:col-span-2", tone: "from-emerald-500 to-teal-400",
    title: "Paper trading by default",
    body: "Tickets, confirmations, charges preview, an order state machine and an audit trail. Orders execute on real NSE prices as paper trades. Live broker orders stay off until you enable them." },
  { tag: "Risk guardrails", icon: ShieldIcon, span: "lg:col-span-4", tone: "from-amber-500 to-orange-500",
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
      initial={reduce ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-70px" }}
      transition={{ duration: 0.65, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

type TickerItem = { symbol: string; name: string; lastPrice?: number; changePct?: number };

function Ticker() {
  const [items, setItems] = useState<TickerItem[]>([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/market/indices").then((r) => r.json()).then((j: { indices?: { symbol: string; name: string; lastPrice: number; changePct: number }[] }) => {
      if (alive && Array.isArray(j.indices)) setItems(j.indices);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const fallback: TickerItem[] = ["NIFTY 50", "SENSEX", "BANK NIFTY", "NSE EQUITIES", "BSE EQUITIES", "NIFTY 50", "SENSEX", "BANK NIFTY", "NSE EQUITIES", "BSE EQUITIES"].map((name) => ({ symbol: name, name }));
  const list: TickerItem[] = items.length ? [...items, ...items] : fallback;
  return (
    <div className="relative overflow-hidden border-y border-white/[0.07] bg-white/[0.02] py-3.5">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-[#05070f] to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-[#05070f] to-transparent" />
      <div className="flex w-max animate-marquee items-center gap-10 whitespace-nowrap px-4">
        {list.map((it, i) => (
          <div key={`${it.symbol}-${i}`} className="flex items-center gap-2.5 text-xs">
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
  const reduce = useReducedMotion();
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
    return () => { alive = false; };
  }, []);

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const change = last && prev ? ((last.close - prev.close) / prev.close) * 100 : 0;

  return (
    <motion.div
      className="relative"
      initial={reduce ? false : { opacity: 0, y: 28, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.9, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="absolute -inset-8 -z-10 rounded-[3rem] bg-[radial-gradient(closest-side,rgba(99,102,241,0.35),rgba(56,189,248,0.12),transparent)] blur-2xl" />
      <div className="glass-strong relative overflow-hidden rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white shadow-lg shadow-indigo-500/30">R</span>
            <div>
              <p className="text-sm font-semibold text-white">RELIANCE <span className="font-normal text-slate-500">· NSE</span></p>
              <p className="text-[11px] text-slate-400">Real daily prices · Yahoo Finance · may be delayed</p>
            </div>
          </div>
          <span className={cn("hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-wider sm:inline-flex", source === "DEMO_SIMULATED" ? "border-amber-400/30 bg-amber-400/10 text-amber-300" : "border-emerald-400/25 bg-emerald-400/10 text-emerald-300")}>
            <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" /></span>
            {source || "REAL DATA"}
          </span>
        </div>

        {!mounted ? (
          <div className="h-[340px] rounded-2xl shimmer opacity-30" />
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
            {candles.length > 0 ? (
              <PriceChart candles={candles} height={300} />
            ) : (
              <div className="h-[300px] rounded-2xl shimmer opacity-30" />
            )}
          </>
        )}
        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.07] pt-3 text-center">
          {[["180", "sessions"], ["Daily", "candles"], ["Yahoo", "data source"]].map(([a, b]) => (
            <div key={b}><p className="text-xs font-semibold text-slate-200">{a}</p><p className="text-[10px] text-slate-500">{b}</p></div>
          ))}
        </div>
      </div>

      <div className="glass absolute -right-3 -top-5 hidden animate-float items-center gap-2.5 rounded-2xl px-3.5 py-2.5 sm:flex lg:-right-7">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-400/15 text-emerald-300"><PulseIcon className="h-4 w-4" /></span>
        <div><p className="text-[10px] uppercase tracking-wider text-slate-400">Signal preview</p><p className="text-xs font-semibold text-white">Golden cross · BUY</p></div>
      </div>
      <div className="glass absolute -bottom-5 -left-3 hidden animate-float-delayed items-center gap-2.5 rounded-2xl px-3.5 py-2.5 sm:flex lg:-left-7">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-400/15 text-indigo-300"><ShieldIcon className="h-4 w-4" /></span>
        <div><p className="text-[10px] uppercase tracking-wider text-slate-400">Risk guard</p><p className="text-xs font-semibold text-white">Kill switch ready</p></div>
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
          <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-slate-400"><SparkIcon className="h-3.5 w-3.5 text-indigo-300" /> Every signal shows its reason in plain English.</div>
        </div>
      </div>
    );
  }
  if (i === 1) {
    return (
      <div className="grid gap-2.5 rounded-2xl border border-white/[0.07] bg-black/25 p-4">
        {[["Brokerage", 34], ["STT", 58], ["Exchange", 42], ["GST", 70], ["Stamp duty", 26]].map(([label, w], k) => (
          <div key={label} className="grid grid-cols-[76px_1fr] items-center gap-2 text-[11px]">
            <span className="text-slate-400">{label}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><span className="block h-full animate-bar rounded-full bg-gradient-to-r from-sky-400 to-cyan-300" style={{ width: `${w}%`, animationDelay: `${k * 90}ms` }} /></span>
          </div>
        ))}
        <p className="text-[10px] text-slate-500">Sample cost split · rates are editable</p>
      </div>
    );
  }
  if (i === 2) {
    return (
      <div className="rounded-2xl border border-white/[0.07] bg-black/25 p-4 text-xs">
        <div className="flex items-center justify-between"><span className="font-semibold text-white">RELIANCE</span><span className="rounded-md bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">PAPER</span></div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[["Side", "BUY"], ["Qty", "10"], ["Type", "MARKET"]].map(([a, b]) => <div key={a} className="rounded-xl bg-white/[0.04] px-2 py-2"><p className="text-[9px] uppercase tracking-wider text-slate-500">{a}</p><p className="mt-0.5 font-semibold text-slate-200">{b}</p></div>)}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-300"><CheckCircleIcon className="h-3.5 w-3.5" /> Confirmation required before submit</p>
      </div>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {[["Kill switch", "Blocks every order instantly"], ["Max order value", "Caps order size in rupees"], ["Daily loss limit", "Stops trading after a bad day"], ["Audit trail", "Append-only record of actions"]].map(([a, b]) => (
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
  const hover = reduce ? undefined : { y: -6 };

  return (
    <div className="landing-dark dark relative min-h-dvh overflow-x-hidden">
      <motion.div style={{ scaleX: progress }} className="fixed inset-x-0 top-0 z-[70] h-[2px] origin-left bg-gradient-to-r from-indigo-500 via-sky-400 to-teal-300" />

      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#05070f]/75 backdrop-blur-xl">
        <div className="container flex h-16 items-center gap-6">
          <Link href="/" className="shrink-0 text-white" aria-label="TradeMind AI home"><Brand /></Link>
          <nav className="hidden items-center gap-7 text-sm text-slate-400 lg:flex" aria-label="Site">
            {[["Features", "#features"], ["How it works", "#how"], ["Strategies", "#strategies"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([label, href]) => (
              <a key={href} href={href} className="relative py-1 transition-colors hover:text-white">{label}</a>
            ))}
            <Link href="/legal/risk-disclosure" className="transition-colors hover:text-white">Risk disclosure</Link>
          </nav>
          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm", className: "text-slate-300 hover:bg-white/[0.07] hover:text-white" })}>Sign in</Link>
            <Link href="/signup" className={buttonVariants({ size: "sm", className: "shine rounded-lg px-4" })}>Get started <ArrowUpRightIcon className="h-3.5 w-3.5" /></Link>
          </div>
          <button className="ml-auto grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-slate-200 sm:hidden" onClick={() => setMenu(!menu)} aria-label="Toggle menu" aria-expanded={menu}>
            {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        <AnimatePresence>
          {menu && (
            <motion.nav initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-white/[0.06] bg-[#070a15] sm:hidden" aria-label="Mobile menu">
              <div className="container grid gap-1 py-3 text-sm">
                {[["Features", "#features"], ["How it works", "#how"], ["Strategies", "#strategies"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([label, href]) => (
                  <a key={href} href={href} onClick={() => setMenu(false)} className="rounded-xl px-3 py-2.5 text-slate-300 hover:bg-white/[0.06] hover:text-white">{label}</a>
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

      {/* Hero */}
      <section className="relative overflow-hidden pb-24 pt-16 sm:pt-20 lg:pb-32 lg:pt-28">
        <div className="pointer-events-none absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_72%)]" />
        <div className="pointer-events-none absolute -left-40 -top-40 h-[520px] w-[520px] animate-blob rounded-full bg-indigo-600/25 blur-[110px]" />
        <div className="pointer-events-none absolute -right-32 top-20 h-[460px] w-[460px] animate-blob-slow rounded-full bg-sky-500/20 blur-[110px]" />
        <div className="pointer-events-none absolute bottom-0 left-1/3 h-[300px] w-[420px] rounded-full bg-teal-400/10 blur-[100px]" />
        <div className="container relative grid items-center gap-16 lg:grid-cols-[1.05fr_0.95fr]">
          <motion.div initial={reduce ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-1.5 pl-2 pr-3.5 text-xs text-slate-300 backdrop-blur">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-indigo-500/20 text-indigo-300"><ShieldIcon className="h-3 w-3" /></span>
              Real NSE data · live trading OFF by default
            </span>
            <h1 className="mt-6 text-[2.6rem] font-bold leading-[1.05] tracking-[-0.035em] text-white sm:text-6xl lg:text-[4.1rem]">
              Research and backtest Indian equities with{" "}
              <span className="animate-text-shine">your eyes open.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-400 sm:text-lg">
              TradeMind AI is a transparent research, backtesting and paper-trading workspace for NSE/BSE investors. Realistic Indian cost modelling, honest risk metrics and a paper order pipeline — before a single real rupee is at stake.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className={buttonVariants({ size: "lg", className: "shine group" })}>Start free <ArrowRightIcon className="transition-transform group-hover:translate-x-0.5" /></Link>
              <Link href="/lab" className={buttonVariants({ size: "lg", variant: "outline", className: "group border-white/15 bg-white/[0.03] text-white hover:border-white/25 hover:bg-white/[0.08] hover:text-white" })}><PlayIcon className="h-4 w-4" /> Explore the strategy lab</Link>
            </div>
            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5"><CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" /> No credit card</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" /> No advice</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" /> No guaranteed returns</span>
            </p>
            <div className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/[0.08] pt-6">
              {[["5", "explained strategies"], ["NSE + BSE", "market coverage"], ["₹0", "to start researching"]].map(([a, b]) => (
                <div key={b}><p className="text-xl font-bold tracking-tight text-white sm:text-2xl">{a}</p><p className="mt-0.5 text-[11px] text-slate-500 sm:text-xs">{b}</p></div>
              ))}
            </div>
          </motion.div>
          <HeroChart />
        </div>
      </section>

      <Ticker />

      {/* Features */}
      <section id="features" className="relative py-24 sm:py-28">
        <div className="container">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-300">Everything you need</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Built for careful investors</h2>
            <p className="mt-4 text-slate-400">Institutional-grade tooling, without the black boxes. Every number comes with context and every order comes with a guardrail.</p>
          </Reveal>
          <div className="mt-12 grid gap-5 lg:grid-cols-6">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <Reveal key={f.title} delay={i * 0.07} className={f.span}>
                  <motion.article whileHover={hover} transition={{ type: "spring", stiffness: 300, damping: 24 }} className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.035] p-6 transition-colors hover:border-indigo-400/30 hover:bg-white/[0.055] sm:p-7">
                    <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-indigo-500/15 opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-100" />
                    <div className="relative flex items-center justify-between">
                      <span className={cn("grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-lg", f.tone)}><Icon className="h-5 w-5" /></span>
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">{f.tag}</span>
                    </div>
                    <h3 className="relative mt-5 text-xl font-semibold tracking-tight text-white">{f.title}</h3>
                    <p className="relative mt-2.5 text-sm leading-relaxed text-slate-400">{f.body}</p>
                    <div className="relative mt-auto pt-6"><FeatureVisual i={i} /></div>
                  </motion.article>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="relative border-y border-white/[0.06] bg-white/[0.018] py-24 sm:py-28">
        <div className="container">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">How it works</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">From idea to honest answer in four steps</h2>
          </Reveal>
          <div className="relative mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            <div className="pointer-events-none absolute left-[12%] right-[12%] top-10 hidden h-px bg-gradient-to-r from-transparent via-indigo-400/40 to-transparent lg:block" />
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              return (
                <Reveal key={s.n} delay={i * 0.08}>
                  <div className="group relative h-full rounded-3xl border border-white/[0.08] bg-[#0a0e1c]/80 p-6 backdrop-blur transition-colors hover:border-sky-400/30">
                    <div className="flex items-center justify-between">
                      <span className="relative grid h-12 w-12 place-items-center rounded-2xl border border-indigo-400/25 bg-indigo-500/10 text-indigo-300"><Icon className="h-5 w-5" /></span>
                      <span className="tabular text-xs font-bold tracking-[0.2em] text-slate-600">{s.n}</span>
                    </div>
                    <h3 className="mt-5 font-semibold text-white">{s.t}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-400">{s.d}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Strategies */}
      <section id="strategies" className="relative py-24 sm:py-28">
        <div className="pointer-events-none absolute right-0 top-1/3 h-[380px] w-[380px] rounded-full bg-violet-600/15 blur-[110px]" />
        <div className="container relative">
          <Reveal className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-teal-300">Strategy lab</span>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Five strategies, zero black boxes</h2>
              <p className="mt-4 text-slate-400">Open any strategy to see its rules, tune its parameters and read the reasoning behind each trade.</p>
            </div>
            <Link href="/lab" className="group inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-indigo-300 hover:text-indigo-200">Open the lab <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link>
          </Reveal>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {STRATEGIES.map((s, i) => (
              <Reveal key={s.id} delay={i * 0.06}>
                <Link href={`/lab/${s.id}`} className="group flex h-full flex-col rounded-3xl border border-white/[0.08] bg-white/[0.03] p-5 transition-all duration-300 hover:-translate-y-1.5 hover:border-indigo-400/35 hover:bg-white/[0.055] hover:shadow-[0_24px_50px_-24px_rgba(99,102,241,0.65)]">
                  <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-black/25 p-2"><StrategyGlyph id={s.id} /></div>
                  <h3 className="mt-4 text-sm font-semibold leading-snug text-white">{s.name}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{s.tagline}</p>
                  <span className="mt-auto flex items-center gap-1.5 pt-5 text-[11px] font-semibold text-indigo-300 opacity-80 transition-opacity group-hover:opacity-100">Configure & backtest <ArrowUpRightIcon className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></span>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="relative border-y border-white/[0.06] bg-white/[0.018] py-24 sm:py-28">
        <div className="container">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-300">Pricing</span>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Free to start. Honest about what comes next.</h2>
          </Reveal>
          <div className="mx-auto mt-12 grid max-w-5xl gap-5 md:grid-cols-3">
            {PRICING.map((p, i) => (
              <Reveal key={p.name} delay={i * 0.08} className="h-full">
                <div className={cn("relative flex h-full flex-col rounded-3xl p-7", p.highlight ? "gradient-border shadow-[0_30px_70px_-30px_rgba(99,102,241,0.7)]" : "border border-white/[0.08] bg-white/[0.03]")}>
                  {p.highlight && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-white shadow-lg">Start here</span>}
                  <p className="text-sm font-semibold text-slate-200">{p.name}</p>
                  <p className="mt-3 text-4xl font-bold tracking-tight text-white">{p.price}</p>
                  <p className="mt-1 text-xs text-slate-500">{p.note}</p>
                  <ul className="mt-6 grid gap-3 text-sm text-slate-300">
                    {p.items.map((item) => <li key={item} className="flex gap-2.5"><CheckCircleIcon className={cn("mt-0.5 h-4 w-4 shrink-0", p.highlight ? "text-indigo-300" : "text-slate-500")} /><span>{item}</span></li>)}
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
                  <div className={cn("overflow-hidden rounded-2xl border transition-colors", open ? "border-indigo-400/30 bg-white/[0.05]" : "border-white/[0.08] bg-white/[0.025] hover:border-white/[0.16]")}>
                    <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6" onClick={() => setOpenFaq(open ? null : i)} aria-expanded={open}>
                      <span className="text-sm font-semibold text-white sm:text-[15px]">{f.q}</span>
                      <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/10 transition-transform duration-300", open && "rotate-180 border-indigo-400/30 bg-indigo-500/15 text-indigo-300")}><ChevronDown className="h-4 w-4" aria-hidden /></span>
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
                          <p className="px-5 pb-5 text-sm leading-relaxed text-slate-400 sm:px-6">{f.a}</p>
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
            <div className="relative overflow-hidden rounded-[2rem] border border-indigo-400/25 bg-[linear-gradient(135deg,#1b1f4b_0%,#111633_45%,#0b2233_100%)] px-6 py-14 text-center sm:px-12 sm:py-20">
              <div className="pointer-events-none absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
              <div className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 animate-blob rounded-full bg-indigo-500/35 blur-[90px]" />
              <div className="pointer-events-none absolute -bottom-28 -right-16 h-80 w-80 animate-blob-slow rounded-full bg-teal-400/25 blur-[100px]" />
              <div className="relative mx-auto max-w-2xl">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-white/10 text-white backdrop-blur"><LogoMark className="h-8 w-8" /></span>
                <h2 className="mt-5 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">Test your ideas before you trust them.</h2>
                <p className="mx-auto mt-4 max-w-xl text-slate-300">Free account, real market data, paper orders — and honest metrics that try to talk you out of bad strategies.</p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                  <Link href="/signup" className={buttonVariants({ size: "lg", variant: "secondary", className: "shine bg-white text-slate-950 hover:bg-slate-100 hover:text-slate-950" })}>Create free account <ArrowRightIcon /></Link>
                  <Link href="/login" className={buttonVariants({ size: "lg", variant: "outline", className: "border-white/20 bg-white/[0.04] text-white hover:border-white/35 hover:bg-white/[0.1] hover:text-white" })}>Sign in</Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/[0.07] bg-[#04060c] pb-10 pt-14 text-sm text-slate-400">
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
