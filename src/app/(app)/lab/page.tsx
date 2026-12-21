import Link from "next/link";
import { FlaskConical, Plus, TrendingUp, Wrench } from "lucide-react";
import { STRATEGIES } from "@/lib/engine/strategies";

export default function LabIndexPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Strategy Lab</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Five transparent strategies or build your own with no code. Each one shows its exact
          rules in plain English, every parameter range, and the reasoning behind every trade it
          produces. No black boxes — and no promises: read the risks panel on each strategy page.
        </p>
      </div>
      <Link
        href="/lab/builder"
        className="group flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-[linear-gradient(135deg,hsl(var(--primary)/0.12),hsl(var(--primary)/0.02))] p-5 shadow-card transition-shadow hover:shadow-pop"
      >
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/15 text-primary">
          <Wrench className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-semibold">
            Custom Strategy Builder <Plus className="h-4 w-4 text-primary" aria-hidden />
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Mix indicators (SMA, EMA, RSI, MACD, Bollinger, ATR, VWAP, 52-week highs), add stop-loss,
            target and trailing exits, backtest it, then turn on daily auto paper trading.
          </p>
        </div>
        <span className="text-xs font-medium text-primary group-hover:underline">Open builder →</span>
      </Link>
      <div className="grid gap-4 md:grid-cols-2">
        {STRATEGIES.map((s) => (
          <Link
            key={s.id}
            href={`/lab/${s.id}`}
            className="group rounded-lg border bg-card p-5 shadow-card transition-shadow hover:shadow-pop"
          >
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-primary" aria-hidden />
              <h2 className="font-semibold">{s.name}</h2>
              <TrendingUp className="ml-auto h-4 w-4 text-muted-opacity-40" aria-hidden />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{s.tagline}</p>
            <p className="mt-3 line-clamp-3 text-sm leading-relaxed">{s.plainEnglish}</p>
            <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
              {s.params.map((p) => (
                <span key={p.key} className="rounded-full bg-secondary px-2 py-0.5 text-muted-foreground">
                  {p.label}: {p.default}
                </span>
              ))}
            </div>
            <p className="mt-3 text-xs text-primary group-hover:underline">Configure & backtest →</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
