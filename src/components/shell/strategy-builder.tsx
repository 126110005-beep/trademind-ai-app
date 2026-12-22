"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Info, Play, Plus, Save, Trash2, X } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import {
  DEFAULT_PERIODS,
  defaultCustomRules,
  OPERAND_KINDS,
  type ConditionOp,
  type CustomRules,
  type Operand,
  type OperandKind,
  type RuleCondition,
} from "@/lib/engine/custom";
import type { InstrumentInfo } from "@/lib/market/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";

const OPERAND_LABELS: Record<OperandKind, string> = {
  PRICE: "Price (close)",
  SMA: "SMA (simple average)",
  EMA: "EMA (exponential average)",
  RSI: "RSI",
  MACD: "MACD line",
  MACD_SIGNAL: "MACD signal line",
  BOLL_UPPER: "Bollinger upper band",
  BOLL_LOWER: "Bollinger lower band",
  ATR: "ATR (volatility)",
  HIGH_52W: "52-week high",
  LOW_52W: "52-week low",
  VWAP: "Rolling VWAP",
  CONST: "Fixed value",
};

const OP_LABELS: Record<ConditionOp, string> = {
  CROSSES_ABOVE: "Crosses above",
  CROSSES_BELOW: "Crosses below",
  GREATER_THAN: "Is above",
  LESS_THAN: "Is below",
};

const NO_PERIOD: OperandKind[] = ["PRICE", "MACD", "MACD_SIGNAL", "HIGH_52W", "LOW_52W", "CONST"];

function needsPeriod(kind: OperandKind): boolean {
  return !NO_PERIOD.includes(kind);
}

function newOperand(kind: OperandKind): Operand {
  if (kind === "CONST") return { kind, value: 100 };
  return needsPeriod(kind) ? { kind, period: DEFAULT_PERIODS[kind] } : { kind };
}

function newCondition(): RuleCondition {
  return { left: { kind: "PRICE" }, op: "CROSSES_ABOVE", right: { kind: "SMA", period: 50 } };
}

interface SavedStrategyItem {
  id: string;
  name: string;
  strategyId: string;
  symbol: string;
  customRules: CustomRules | null;
  autoPaper: boolean;
  lastAutoBar: string;
  lastAutoAt: string | null;
  createdAt: string;
}

function OperandEditor({
  value,
  onChange,
  label,
}: {
  value: Operand;
  onChange: (o: Operand) => void;
  label: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <Select value={value.kind} onValueChange={(v) => onChange(newOperand(v as OperandKind))}>
        <SelectTrigger aria-label={label} className="h-9 min-w-[150px] flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {OPERAND_KINDS.map((k) => (
            <SelectItem key={k} value={k}>{OPERAND_LABELS[k]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {needsPeriod(value.kind) && (
        <Input
          type="number"
          aria-label={`${label} period`}
          title="Period in daily bars"
          className="h-9 w-20"
          min={1}
          max={300}
          value={value.period ?? DEFAULT_PERIODS[value.kind]}
          onChange={(e) => onChange({ ...value, period: Math.max(1, Number(e.target.value) || 1) })}
        />
      )}
      {value.kind === "CONST" && (
        <Input
          type="number"
          aria-label={`${label} fixed value`}
          title="Fixed value"
          className="h-9 w-24"
          value={value.value ?? 0}
          onChange={(e) => onChange({ ...value, value: Number(e.target.value) })}
        />
      )}
    </div>
  );
}

function ConditionRow({
  cond,
  onChange,
  onRemove,
  canRemove,
  tag,
}: {
  cond: RuleCondition;
  onChange: (c: RuleCondition) => void;
  onRemove: () => void;
  canRemove: boolean;
  tag: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-secondary/30 p-2.5">
      <Badge variant="secondary" className="shrink-0">{tag}</Badge>
      <OperandEditor label={`${tag} left side`} value={cond.left} onChange={(left) => onChange({ ...cond, left })} />
      <Select value={cond.op} onValueChange={(v) => onChange({ ...cond, op: v as ConditionOp })}>
        <SelectTrigger aria-label={`${tag} condition`} className="h-9 w-[150px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(OP_LABELS).map(([k, l]) => (
            <SelectItem key={k} value={k}>{l}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <OperandEditor label={`${tag} right side`} value={cond.right} onChange={(right) => onChange({ ...cond, right })} />
      {canRemove && (
        <button
          type="button"
          className="rounded p-1.5 text-muted-foreground hover:text-danger"
          onClick={onRemove}
          aria-label={`Remove ${tag}`}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function StrategyBuilder() {
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState("My strategy");
  const [symbol, setSymbol] = useState("RELIANCE");
  const [rules, setRules] = useState<CustomRules>(defaultCustomRules());
  const [deleteTarget, setDeleteTarget] = useState<SavedStrategyItem | null>(null);

  const instruments = useQuery({
    queryKey: ["instruments-all"],
    queryFn: () => api<{ instruments: InstrumentInfo[] }>("/api/instruments?limit=200"),
  });
  const saved = useQuery({
    queryKey: ["saved-strategies"],
    queryFn: () => api<{ strategies: SavedStrategyItem[] }>("/api/strategies"),
  });

  const run = useMutation({
    mutationFn: () =>
      api<{ runId: string }>("/api/backtests", {
        method: "POST",
        body: { strategyId: "custom", symbol, params: {}, customRules: rules },
      }),
    onSuccess: (res) => {
      toast.success("Backtest complete");
      qc.invalidateQueries({ queryKey: ["backtest-list"] });
      router.push(`/backtests/${res.runId}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const save = useMutation({
    mutationFn: () =>
      api<{ strategy: SavedStrategyItem }>("/api/strategies", {
        method: "POST",
        body: { name: name.trim(), strategyId: "custom", symbol, params: {}, customRules: rules, autoPaper: false },
      }),
    onSuccess: () => {
      toast.success("Strategy saved");
      qc.invalidateQueries({ queryKey: ["saved-strategies"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleAuto = useMutation({
    mutationFn: ({ id, autoPaper }: { id: string; autoPaper: boolean }) =>
      api(`/api/strategies/${id}`, { method: "PATCH", body: { autoPaper } }),
    onSuccess: (_data, vars) => {
      toast.success(vars.autoPaper ? "Auto paper trading ON — runs once daily on the last completed candle" : "Auto paper trading off");
      qc.invalidateQueries({ queryKey: ["saved-strategies"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/strategies/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Saved strategy deleted");
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ["saved-strategies"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateEntry = (i: number, c: RuleCondition) => setRules({ ...rules, entry: rules.entry.map((x, j) => (j === i ? c : x)) });
  const updateExit = (i: number, c: RuleCondition) => setRules({ ...rules, exit: rules.exit.map((x, j) => (j === i ? c : x)) });

  const loadSaved = (s: SavedStrategyItem) => {
    if (!s.customRules) {
      toast.error("This is a built-in strategy. Open it from the Strategy Lab instead.");
      return;
    }
    setRules({ ...defaultCustomRules(), ...s.customRules });
    setName(s.name);
    setSymbol(s.symbol || "RELIANCE");
    toast.success(`Loaded "${s.name}"`);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const riskInput = (key: "stopLossPct" | "targetPct" | "trailingStopPct" | "maxHoldingDays", label: string, help: string, max: number) => (
    <div className="grid gap-1">
      <Label htmlFor={`rule-${key}`}>{label}</Label>
      <Input
        id={`rule-${key}`}
        type="number"
        min={0}
        max={max}
        step={key === "maxHoldingDays" ? 1 : 0.5}
        value={rules[key]}
        onChange={(e) => setRules({ ...rules, [key]: Math.max(0, Number(e.target.value) || 0) })}
      />
      <p className="text-[10px] text-muted-foreground">{help}</p>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Strategy Builder</h1>
        <Badge variant="secondary">No code · daily candles · no look-ahead</Badge>
        <Link href="/lab" className="ml-auto text-sm text-primary hover:underline">← Strategy Lab</Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle className="text-base">1. Name and instrument</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="b-name">Strategy name</Label>
                <Input id="b-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="b-symbol">Instrument (NSE)</Label>
                <Select value={symbol} onValueChange={setSymbol} disabled={instruments.isLoading || instruments.isError}>
                  <SelectTrigger id="b-symbol"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    {(instruments.data?.instruments ?? []).filter((i) => !i.isIndex).map((i) => (
                      <SelectItem key={i.symbol} value={i.symbol}>{i.symbol} — {i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {instruments.isLoading && <Skeleton className="h-10 w-full sm:col-span-2" />}
              {instruments.isError && <div className="sm:col-span-2"><ErrorState title="Instrument list unavailable" description="Retry to load the market instruments." action={<Button variant="outline" size="sm" onClick={() => instruments.refetch()}>Retry</Button>} /></div>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Entry rules</CardTitle>
              <p className="text-xs text-muted-foreground">All entry rules must be true on the same daily close. The order is placed at the next day&apos;s open.</p>
            </CardHeader>
            <CardContent className="grid gap-2.5">
              {rules.entry.map((c, i) => (
                <ConditionRow
                  key={i}
                  tag={`Entry ${i + 1}`}
                  cond={c}
                  onChange={(v) => updateEntry(i, v)}
                  onRemove={() => setRules({ ...rules, entry: rules.entry.filter((_, j) => j !== i) })}
                  canRemove={rules.entry.length > 1}
                />
              ))}
              {rules.entry.length < 3 && (
                <Button variant="outline" size="sm" className="w-fit" onClick={() => setRules({ ...rules, entry: [...rules.entry, newCondition()] })}>
                  <Plus className="h-4 w-4" aria-hidden /> Add entry rule
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">3. Exit rules</CardTitle>
              <p className="text-xs text-muted-foreground">Any exit rule can close the position. Exit rules are optional if you use risk exits below.</p>
            </CardHeader>
            <CardContent className="grid gap-2.5">
              {rules.exit.map((c, i) => (
                <ConditionRow
                  key={i}
                  tag={`Exit ${i + 1}`}
                  cond={c}
                  onChange={(v) => updateExit(i, v)}
                  onRemove={() => setRules({ ...rules, exit: rules.exit.filter((_, j) => j !== i) })}
                  canRemove
                />
              ))}
              {rules.exit.length === 0 && (
                <p className="text-xs text-muted-foreground">No indicator exit rules. Positions close only on the risk exits below.</p>
              )}
              {rules.exit.length < 3 && (
                <Button variant="outline" size="sm" className="w-fit" onClick={() => setRules({ ...rules, exit: [...rules.exit, newCondition()] })}>
                  <Plus className="h-4 w-4" aria-hidden /> Add exit rule
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">4. Risk exits</CardTitle>
              <p className="text-xs text-muted-foreground">Use 0 to turn an exit off. These exits are checked on each daily close and execute at the next day&apos;s open.</p>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-4">
              {riskInput("stopLossPct", "Stop-loss (%)", "Exit after a fall from entry", 50)}
              {riskInput("targetPct", "Target profit (%)", "Exit after a rise from entry", 200)}
              {riskInput("trailingStopPct", "Trailing stop (%)", "Exit after a fall from peak close", 50)}
              {riskInput("maxHoldingDays", "Max holding (days)", "Exit after this many trading days", 500)}
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button onClick={() => run.mutate()} disabled={run.isPending || rules.entry.length === 0}>
              <Play className="h-4 w-4" aria-hidden /> {run.isPending ? "Running backtest…" : "Run backtest"}
            </Button>
            <Button variant="outline" onClick={() => save.mutate()} disabled={save.isPending || !name.trim()}>
              <Save className="h-4 w-4" aria-hidden /> {save.isPending ? "Saving…" : "Save strategy"}
            </Button>
            <span className="text-xs text-muted-foreground">Backtests include Indian charges, slippage, train/test split and walk-forward checks.</span>
          </div>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Info className="h-4 w-4 text-primary" aria-hidden /> How it works</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              <p>Signals use daily closes only. A signal on day N trades at the open of day N+1, so the backtest never peeks at future prices.</p>
              <p>Risk exits compare the close with the entry close (the execution price is next day&apos;s open, so real fills can differ).</p>
              <p><b>Auto paper trading:</b> after you save a strategy, turn on Auto paper in the list below. The daily cron job checks the last completed daily candle and places PAPER market orders within your risk limits. It sends you a notification on each action.</p>
              <p>Only paper orders are placed. Live trading stays off unless the platform enables it.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Saved strategies</CardTitle>
              <p className="text-xs text-muted-foreground">Load, delete, or turn on daily auto paper trading.</p>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {saved.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : saved.isError ? (
                <ErrorState title="Saved strategies couldn’t load" description="Your saved strategies are unchanged. Retry to load them." action={<Button variant="outline" size="sm" onClick={() => saved.refetch()}>Retry</Button>} />
              ) : (saved.data?.strategies.length ?? 0) === 0 ? (
                <EmptyState title="No saved strategies yet" description="Save a strategy above to turn on auto paper trading or share it later." />
              ) : (
                saved.data!.strategies.map((s) => (
                  <div key={s.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{s.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {s.symbol || "No symbol"} · {s.customRules ? "Custom rules" : s.strategyId.replace(/_/g, " ")}
                        </p>
                        {s.lastAutoAt && (
                          <p className="mt-0.5 text-[10px] text-muted-foreground">Last auto check: {fmtDateTime(s.lastAutoAt)} (bar {s.lastAutoBar || "—"})</p>
                        )}
                      </div>
                      <label className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                        Auto paper
                        <Switch
                          checked={s.autoPaper}
                          onCheckedChange={(v) => toggleAuto.mutate({ id: s.id, autoPaper: v })}
                          aria-label={`Auto paper for ${s.name}`}
                        />
                      </label>
                    </div>
                    <div className="mt-2 flex gap-2">
                      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => loadSaved(s)}>Load</Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-danger hover:text-danger"
                        onClick={() => setDeleteTarget(s)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete saved strategy?</DialogTitle>
            <DialogDescription>
              “{deleteTarget?.name}” will be removed. This can’t be undone and will stop its auto paper schedule.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={remove.isPending}>Keep strategy</Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleteTarget) remove.mutate(deleteTarget.id);
              }}
              disabled={!deleteTarget || remove.isPending}
            >
              {remove.isPending ? "Deleting…" : "Delete strategy"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
