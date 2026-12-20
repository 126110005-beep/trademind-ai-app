import Link from "next/link";
import { FlaskConical, TrendingUp } from "lucide-react";
import { STRATEGIES } from "@/lib/engine/strategies";

export default function LabIndexPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Strategy Lab</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Five transparent strategies. Each one shows its exact rules in plain English, every
          parameter range, and the reasoning behind every trade it produces. No black boxes —
          and no promises: read the risks panel on each strategy page.
        </p>
      </div>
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
