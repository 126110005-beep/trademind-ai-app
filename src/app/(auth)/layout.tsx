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
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-foreground">
        Skip to content
      </a>
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-[#101a1d] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">

        <Link href="/" className="relative z-10 w-fit text-white" aria-label="TradeMind AI home">
          <Brand />
        </Link>

        <div className="relative z-10 my-10 max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300">
          <span className="h-1.5 w-1.5 rounded-full bg-[#67c9b6]" />
            Research workspace · paper trading by default
          </span>
          <h2 className="mt-6 text-4xl font-semibold leading-[1.08] tracking-[-0.035em] xl:text-[2.75rem]">
            Clarity before capital. <span className="text-gradient">Every single time.</span>
          </h2>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-slate-400">
            Backtest transparent strategies, see the real cost of every trade and practise with paper orders — before a single real rupee is at stake.
          </p>

          <div className="glass mt-8 rounded-xl p-4">
            <div className="flex items-center justify-between px-1">
              <div>
                <p className="text-xs font-medium text-slate-400">Signal preview</p>
                <p className="mt-0.5 text-sm font-semibold text-white">SMA Crossover · RELIANCE</p>
              </div>
              <span className="rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-300">BUY · NEXT OPEN</span>
            </div>
            <div className="mt-2 overflow-hidden rounded-lg border border-white/10 bg-black/20 p-2">
              <StrategyGlyph id="sma_crossover" />
            </div>
          </div>

          <ul className="mt-8 grid gap-4">
            {POINTS.map((p) => {
              const Icon = p.icon;
              return (
                <li key={p.title} className="flex gap-3">
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.05] text-[#67c9b6]"><Icon className="h-4 w-4" /></span>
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
      <main id="main-content" className="relative flex min-h-dvh items-center justify-center px-4 py-10 sm:px-8">
        <div className="relative w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center justify-center gap-2.5 font-bold lg:hidden" aria-label="TradeMind AI home">
            <Brand />
          </Link>
          <div className="[&>*]:rounded-xl [&>*]:border-border [&>*]:shadow-sm">{children}</div>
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
