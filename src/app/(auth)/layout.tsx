import Link from "next/link";
import { Brand, CheckCircleIcon, LockIcon, PulseIcon, ShieldIcon, StrategyGlyph } from "@/components/brand";

const POINTS = [
  { icon: PulseIcon, title: "Real NSE/BSE data", body: "Live quotes and daily candles from Yahoo Finance, clearly labelled on every screen." },
  { icon: ShieldIcon, title: "Paper trading first", body: "Full order pipeline with confirmations, charges preview and an audit trail." },
  { icon: LockIcon, title: "Your data stays yours", body: "Encrypted broker tokens, revocable sessions and one-click export or deletion." },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-background lg:grid lg:grid-cols-[1.02fr_1fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-[#060914] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-70 [mask-image:radial-gradient(ellipse_at_top_left,black_25%,transparent_75%)]" />
        <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] animate-blob rounded-full bg-indigo-600/35 blur-[100px]" />
        <div className="pointer-events-none absolute -bottom-28 -right-20 h-[440px] w-[440px] animate-blob-slow rounded-full bg-teal-400/20 blur-[110px]" />
        <div className="pointer-events-none absolute right-1/4 top-1/3 h-[260px] w-[260px] rounded-full bg-sky-500/15 blur-[90px]" />

        <Link href="/" className="relative z-10 w-fit text-white" aria-label="TradeMind AI home">
          <Brand />
        </Link>

        <div className="relative z-10 my-10 max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300">
            <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" /></span>
            Research workspace · paper trading by default
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-[-0.035em] xl:text-[2.75rem]">
            Clarity before capital. <span className="text-gradient">Every single time.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-slate-400">
            Backtest transparent strategies, see the real cost of every trade and practise with paper orders — before a single real rupee is at stake.
          </p>

          <div className="glass mt-8 rounded-2xl p-4">
            <div className="flex items-center justify-between px-1">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Signal preview</p>
                <p className="mt-0.5 text-sm font-semibold text-white">SMA Crossover · RELIANCE</p>
              </div>
              <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold tracking-wider text-emerald-300">BUY · NEXT OPEN</span>
            </div>
            <div className="mt-2 overflow-hidden rounded-xl border border-white/[0.06] bg-black/25 p-2">
              <StrategyGlyph id="sma_crossover" />
            </div>
          </div>

          <ul className="mt-8 grid gap-4">
            {POINTS.map((p) => {
              const Icon = p.icon;
              return (
                <li key={p.title} className="flex gap-3">
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-indigo-300"><Icon className="h-4 w-4" /></span>
                  <div>
                    <p className="text-sm font-semibold text-slate-100">{p.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{p.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-slate-500">
          <CheckCircleIcon className="h-4 w-4 text-emerald-400" />
          Research tool only. Not investment advice.
        </div>
      </aside>

      {/* Form panel */}
      <main className="relative flex min-h-dvh items-center justify-center px-4 py-10 sm:px-8">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-[90px]" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-sky-400/10 blur-[90px]" />
        <div className="relative w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center justify-center gap-2.5 font-bold lg:hidden" aria-label="TradeMind AI home">
            <Brand />
          </Link>
          <div className="animate-fade-up [&>*]:rounded-3xl [&>*]:border-border/70 [&>*]:shadow-[0_24px_60px_-24px_rgba(15,23,42,0.25)]">{children}</div>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Demo-first research platform. Live trading is disabled by default.
          </p>
          <p className="mt-2 text-center text-[11px] text-muted-foreground/70">
            Protected by encrypted sessions and same-origin request checks.
          </p>
        </div>
      </main>
    </div>
  );
}
