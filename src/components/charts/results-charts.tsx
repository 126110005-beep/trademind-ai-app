"use client";

import {
  Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import type { EquityPoint } from "@/lib/engine/types";
import { fmtINR, fmtPct } from "@/lib/utils";

export interface EquityPointLite {
  ts: string;
  equity: number;
  benchmark: number;
}

const inrShort = (v: number) =>
  new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export function EquityChart({ points, height = 320 }: { points: EquityPointLite[]; height?: number }) {
  const data = points.map((p) => ({
    ts: p.ts,
    equity: Math.round(p.equity),
    benchmark: Math.round(p.benchmark),
  }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
        <XAxis
          dataKey="ts"
          tick={{ fontSize: 10 }}
          tickLine={false}
          minTickGap={40}
          tickFormatter={(v: string) => String(v).slice(0, 7)}
        />
        <YAxis
          tick={{ fontSize: 10 }}
          tickLine={false}
          tickFormatter={inrShort}
          width={58}
        />
        <Tooltip
          formatter={(value, name) => [
            fmtINR(Number(value)),
            String(name) === "equity" ? "Strategy" : "NIFTY 50 (buy & hold)",
          ]}
          labelStyle={{ color: "hsl(var(--foreground))" }}
          contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
        />
        <Legend formatter={(v: string) => (v === "equity" ? "Strategy" : "NIFTY 50 (buy & hold)")} />
        <Line type="monotone" dataKey="benchmark" stroke="hsl(var(--muted-foreground))" dot={false} strokeWidth={1.5} />
        <Line type="monotone" dataKey="equity" stroke="hsl(var(--primary))" dot={false} strokeWidth={2} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Overlay of several equity curves, each indexed to 100 at its first bar. */
export function EquityCompareChart({
  series,
  height = 340,
}: {
  series: { id: string; label: string; points: EquityPoint[] }[];
  height?: number;
}) {
  const COLORS = ["hsl(var(--primary))", "#f59e0b", "#14b8a6", "#8b5cf6", "#ef4444", "#3b82f6"];
  const rows = new Map<string, Record<string, number | string>>();
  series.forEach((s) => {
    if (s.points.length === 0) return;
    const base = s.points[0].equity || 1;
    for (const p of s.points) {
      const row = rows.get(p.ts) ?? { ts: p.ts };
      row[s.id] = Math.round((p.equity / base) * 10000) / 100;
      rows.set(p.ts, row);
    }
  });
  const data = [...rows.values()].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
        <XAxis dataKey="ts" tick={{ fontSize: 10 }} tickLine={false} minTickGap={40} tickFormatter={(v: string) => String(v).slice(0, 7)} />
        <YAxis tick={{ fontSize: 10 }} tickLine={false} width={48} tickFormatter={(v: number) => `${v}`} />
        <Tooltip
          formatter={(value, name) => [`${Number(value).toFixed(1)}`, series.find((s) => s.id === name)?.label ?? String(name)]}
          labelStyle={{ color: "hsl(var(--foreground))" }}
          contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
        />
        <Legend formatter={(v: string) => series.find((s) => s.id === v)?.label ?? v} />
        {series.map((s, i) => (
          <Line
            key={s.id}
            type="monotone"
            dataKey={s.id}
            name={s.label}
            stroke={COLORS[i % COLORS.length]}
            dot={false}
            strokeWidth={2}
            connectNulls
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function DrawdownChart({
  points,
  height = 180,
}: {
  points: { ts: string; drawdownPct: number }[];
  height?: number;
}) {
  const data = points.map((p) => ({ ts: p.ts, dd: -p.drawdownPct }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
        <XAxis
          dataKey="ts"
          tick={{ fontSize: 10 }}
          tickLine={false}
          minTickGap={40}
          tickFormatter={(v: string) => String(v).slice(0, 7)}
        />
        <YAxis tick={{ fontSize: 10 }} tickLine={false} tickFormatter={(v: number) => `${(v * 100).toFixed(0)}%`} width={48} />
        <Tooltip
          formatter={(value) => [fmtPct(Number(value), 1), "Drawdown"]}
          contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
        />
        <Area type="monotone" dataKey="dd" stroke="hsl(var(--danger))" fill="hsl(var(--danger) / 0.15)" strokeWidth={1.5} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function MonthlyHeatmap({ monthly }: { monthly: { year: number; month: number; returnPct: number }[] }) {
  const years = [...new Set(monthly.map((m) => m.year))].sort();
  const byKey = new Map(monthly.map((m) => [`${m.year}-${m.month}`, m.returnPct]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-separate border-spacing-0.5 text-xs tabular">
        <thead>
          <tr>
            <th className="w-10" />
            {MONTHS.map((m) => (
              <th key={m} className="text-center font-medium text-muted-foreground px-1 py-1">{m}</th>
            ))}
            <th className="text-center font-medium text-muted-foreground px-1">Year</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => {
            const yearReturns = MONTHS.map((_, i) => byKey.get(`${y}-${i + 1}`) ?? null).filter((v) => v !== null) as number[];
            // Compound the monthly returns instead of summing them.
            const yearTotal = (yearReturns.reduce((a, r) => a * (1 + r / 100), 1) - 1) * 100;
            return (
              <tr key={y}>
                <td className="pr-2 font-medium text-muted-foreground">{y}</td>
                {MONTHS.map((_, i) => {
                  const v = byKey.get(`${y}-${i + 1}`);
                  const bg = v === undefined ? undefined : v >= 0 ? `hsl(var(--up) / ${Math.min(0.08 + Math.abs(v) / 30, 0.55)})` : `hsl(var(--down) / ${Math.min(0.08 + Math.abs(v) / 30, 0.55)})`;
                  return (
                    <td key={i} className="rounded text-center py-1" style={{ background: bg }}>
                      {v === undefined ? "" : `${v.toFixed(1)}`}
                    </td>
                  );
                })}
                <td className="rounded text-center py-1 font-semibold" style={{ background: yearTotal >= 0 ? "hsl(var(--up) / 0.25)" : "hsl(var(--down) / 0.25)" }}>
                  {yearTotal.toFixed(1)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Parameter-sensitivity heatmap (CAGR across a 2-param grid). */
export function SensitivityHeatmap({
  cells,
  paramA,
  paramB,
  steps,
}: {
  cells: { a: number; b: number; cagrPct: number; sharpe: number; trades: number }[];
  paramA: string;
  paramB: string;
  steps: number;
}) {
  const aVals = [...new Set(cells.map((c) => c.a))].sort((x, y) => x - y);
  const bVals = [...new Set(cells.map((c) => c.b))].sort((x, y) => x - y);
  const byKey = new Map(cells.map((c) => [`${c.a}|${c.b}`, c]));
  const allCagr = cells.map((c) => c.cagrPct);
  const min = Math.min(...allCagr, 0);
  const max = Math.max(...allCagr, 1);
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs tabular">
        <thead>
          <tr>
            <th className="px-2 py-1 text-left text-muted-foreground font-medium">{paramB} ↓ / {paramA} →</th>
            {aVals.map((a) => (
              <th key={a} className="px-2 py-1 font-medium text-muted-foreground">{a}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bVals.map((b) => (
            <tr key={b}>
              <td className="px-2 py-1 font-medium text-muted-foreground">{b}</td>
              {aVals.map((a) => {
                const c = byKey.get(`${a}|${b}`);
                if (!c) return <td key={a} className="rounded h-8 w-12" />;
                const t = (c.cagrPct - min) / Math.max(max - min, 1);
                const bg = c.cagrPct >= 0 ? `hsl(var(--up) / ${0.15 + t * 0.5})` : `hsl(var(--down) / ${0.15 + (1 - t) * 0.5})`;
                return (
                  <td
                    key={a}
                    className="rounded text-center py-1.5"
                    style={{ background: bg }}
                    title={`${paramA}=${a}, ${paramB}=${b}\nCAGR ${c.cagrPct.toFixed(1)}% · Sharpe ${c.sharpe.toFixed(2)} · ${c.trades} trades`}
                  >
                    {c.cagrPct.toFixed(0)}%
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">
        Each cell re-runs the backtest at that parameter pair ({steps}×{steps} grid). A single bright
        spot surrounded by weak cells is an overfitting signature — prefer robust plateaus.
      </p>
    </div>
  );
}
