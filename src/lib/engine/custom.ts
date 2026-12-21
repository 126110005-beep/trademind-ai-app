import { atr, bollinger, donchian, ema, macd, rollingVwap, rsi, sma } from "./indicators";
import type { Candle, RawSignal, StrategyDef } from "./types";

/**
 * No-code strategy rule engine.
 *
 * A custom strategy is a list of entry conditions (ALL must be true), a list
 * of exit conditions (ANY may be true) and optional risk exits (stop-loss,
 * target, trailing stop, max holding days). Like the built-in strategies,
 * signals only use data at bar i or earlier; the backtester executes at the
 * open of bar i+1, so there is no look-ahead.
 */

export const OPERAND_KINDS = [
  "PRICE",
  "SMA",
  "EMA",
  "RSI",
  "MACD",
  "MACD_SIGNAL",
  "BOLL_UPPER",
  "BOLL_LOWER",
  "ATR",
  "HIGH_52W",
  "LOW_52W",
  "VWAP",
  "CONST",
] as const;
export type OperandKind = (typeof OPERAND_KINDS)[number];

export const CONDITION_OPS = [
  "CROSSES_ABOVE",
  "CROSSES_BELOW",
  "GREATER_THAN",
  "LESS_THAN",
] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

export interface Operand {
  kind: OperandKind;
  period?: number;
  value?: number;
}

export interface RuleCondition {
  left: Operand;
  op: ConditionOp;
  right: Operand;
}

export interface CustomRules {
  entry: RuleCondition[];
  exit: RuleCondition[];
  stopLossPct: number;
  targetPct: number;
  trailingStopPct: number;
  maxHoldingDays: number;
}

export const DEFAULT_PERIODS: Record<OperandKind, number> = {
  PRICE: 0,
  SMA: 50,
  EMA: 20,
  RSI: 14,
  MACD: 0,
  MACD_SIGNAL: 0,
  BOLL_UPPER: 20,
  BOLL_LOWER: 20,
  ATR: 14,
  HIGH_52W: 252,
  LOW_52W: 252,
  VWAP: 20,
  CONST: 0,
};

export function defaultCustomRules(): CustomRules {
  return {
    entry: [
      {
        left: { kind: "PRICE" },
        op: "CROSSES_ABOVE",
        right: { kind: "SMA", period: 50 },
      },
    ],
    exit: [
      {
        left: { kind: "PRICE" },
        op: "CROSSES_BELOW",
        right: { kind: "SMA", period: 50 },
      },
    ],
    stopLossPct: 8,
    targetPct: 0,
    trailingStopPct: 0,
    maxHoldingDays: 0,
  };
}

const SIGNAL_KIND_LABEL: Record<OperandKind, string> = {
  PRICE: "Price",
  SMA: "SMA",
  EMA: "EMA",
  RSI: "RSI",
  MACD: "MACD line",
  MACD_SIGNAL: "MACD signal",
  BOLL_UPPER: "Bollinger upper",
  BOLL_LOWER: "Bollinger lower",
  ATR: "ATR",
  HIGH_52W: "52-week high",
  LOW_52W: "52-week low",
  VWAP: "Rolling VWAP",
  CONST: "Fixed value",
};

const OP_LABEL: Record<ConditionOp, string> = {
  CROSSES_ABOVE: "crosses above",
  CROSSES_BELOW: "crosses below",
  GREATER_THAN: "is above",
  LESS_THAN: "is below",
};

export function describeOperand(o: Operand): string {
  if (o.kind === "CONST") return String(o.value ?? 0);
  const period = o.period ?? DEFAULT_PERIODS[o.kind];
  const usesPeriod = !["PRICE", "MACD", "MACD_SIGNAL", "HIGH_52W", "LOW_52W"].includes(o.kind);
  return usesPeriod ? `${SIGNAL_KIND_LABEL[o.kind]}(${period})` : SIGNAL_KIND_LABEL[o.kind];
}

export function describeCondition(c: RuleCondition): string {
  return `${describeOperand(c.left)} ${OP_LABEL[c.op]} ${describeOperand(c.right)}`;
}

function seriesFor(kind: OperandKind, period: number, value: number | undefined, candles: Candle[]): number[] {
  const closes = candles.map((c) => c.close);
  switch (kind) {
    case "PRICE":
      return closes;
    case "SMA":
      return sma(closes, period);
    case "EMA":
      return ema(closes, period);
    case "RSI":
      return rsi(closes, period);
    case "MACD":
      return macd(closes).macd;
    case "MACD_SIGNAL":
      return macd(closes).signal;
    case "BOLL_UPPER":
      return bollinger(closes, period, 2).upper;
    case "BOLL_LOWER":
      return bollinger(closes, period, 2).lower;
    case "ATR":
      return atr(candles, period);
    case "HIGH_52W":
      return donchian(candles, Math.max(2, period)).upper;
    case "LOW_52W":
      return donchian(candles, Math.max(2, period)).lower;
    case "VWAP":
      return rollingVwap(candles, period);
    case "CONST":
      return new Array<number>(candles.length).fill(value ?? 0);
  }
}

function operandSeries(o: Operand, candles: Candle[], cache: Map<string, number[]>): number[] {
  const period = Math.max(0, Math.round(o.period ?? DEFAULT_PERIODS[o.kind]));
  const key = `${o.kind}:${period}:${o.value ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const series = seriesFor(o.kind, period, o.value, candles);
  cache.set(key, series);
  return series;
}

function conditionAt(c: RuleCondition, i: number, left: number[], right: number[]): boolean {
  const l = left[i];
  const r = right[i];
  if (Number.isNaN(l) || Number.isNaN(r)) return false;
  const prevL = i > 0 ? left[i - 1] : NaN;
  const prevR = i > 0 ? right[i - 1] : NaN;
  const prevOk = !Number.isNaN(prevL) && !Number.isNaN(prevR);
  switch (c.op) {
    case "CROSSES_ABOVE":
      return prevOk && prevL <= prevR && l > r;
    case "CROSSES_BELOW":
      return prevOk && prevL >= prevR && l < r;
    case "GREATER_THAN":
      return l > r;
    case "LESS_THAN":
      return l < r;
  }
}

/** Builds a StrategyDef from user-defined rules. Id is always "custom". */
export function buildCustomStrategy(rules: CustomRules): StrategyDef {
  const entry = rules.entry ?? [];
  const exit = rules.exit ?? [];
  return {
    id: "custom",
    name: "Custom Strategy",
    tagline: "Your own rules, built without code.",
    plainEnglish:
      "Enters when all entry conditions are true and exits when any exit condition or risk exit triggers. Signals use daily closes only, and trades execute at the next day's open.",
    howItWorks: [
      ...entry.map((c) => `Entry (all must match): ${describeCondition(c)}.`),
      ...(exit.length > 0
        ? exit.map((c) => `Exit (any may match): ${describeCondition(c)}.`)
        : ["Exit: risk exits only (no indicator exit rules set)."]),
      "Optional risk exits check the close against entry, target, a trailing peak, or holding time.",
    ],
    risks: [
      "Rules built by testing on history can fit the past and fail in the future.",
      "Daily-close exits execute at the next day's open, so the fill can differ from the signal price.",
      "Long-only, one position at a time, all-in per position size setting.",
    ],
    params: [],
    sensitivityParams: ["", ""],
    signals(candles, params): RawSignal[] {
      void params;
      const cache = new Map<string, number[]>();
      const entrySeries = entry.map((c) => ({
        c,
        left: operandSeries(c.left, candles, cache),
        right: operandSeries(c.right, candles, cache),
      }));
      const exitSeries = exit.map((c) => ({
        c,
        left: operandSeries(c.left, candles, cache),
        right: operandSeries(c.right, candles, cache),
      }));

      const stopPct = Math.max(0, rules.stopLossPct ?? 0);
      const targetPct = Math.max(0, rules.targetPct ?? 0);
      const trailPct = Math.max(0, rules.trailingStopPct ?? 0);
      const maxHold = Math.max(0, Math.round(rules.maxHoldingDays ?? 0));

      const signals: RawSignal[] = [];
      let inPosition = false;
      let entryIdx = -1;
      let entryRef = 0;
      let peakClose = 0;

      for (let i = 1; i < candles.length; i++) {
        const close = candles[i].close;
        if (!inPosition) {
          if (entrySeries.length === 0) continue;
          const allMatch = entrySeries.every((s) => conditionAt(s.c, i, s.left, s.right));
          if (allMatch) {
            inPosition = true;
            entryIdx = i;
            entryRef = close;
            peakClose = close;
            signals.push({
              index: i,
              side: "BUY",
              reason: `Entry rules matched: ${entry.map(describeCondition).join(" AND ")} (close ₹${close.toFixed(2)})`,
              values: {},
            });
          }
          continue;
        }

        // In a position: update the peak used by the trailing stop, then check
        // risk exits before indicator exits.
        peakClose = Math.max(peakClose, close);
        let exitReason: string | null = null;
        if (stopPct > 0) {
          const stop = entryRef * (1 - stopPct / 100);
          if (close <= stop) {
            exitReason = `Stop-loss: close ₹${close.toFixed(2)} fell ${(((entryRef - close) / entryRef) * 100).toFixed(1)}% below entry reference ₹${entryRef.toFixed(2)} (limit ${stopPct}%)`;
          }
        }
        if (!exitReason && targetPct > 0) {
          const target = entryRef * (1 + targetPct / 100);
          if (close >= target) {
            exitReason = `Target reached: close ₹${close.toFixed(2)} rose ${(((close - entryRef) / entryRef) * 100).toFixed(1)}% above entry reference ₹${entryRef.toFixed(2)} (target ${targetPct}%)`;
          }
        }
        if (!exitReason && trailPct > 0) {
          const trail = peakClose * (1 - trailPct / 100);
          if (close <= trail && peakClose > entryRef) {
            exitReason = `Trailing stop: close ₹${close.toFixed(2)} fell ${(((peakClose - close) / peakClose) * 100).toFixed(1)}% from peak close ₹${peakClose.toFixed(2)} (trail ${trailPct}%)`;
          }
        }
        if (!exitReason && maxHold > 0 && i - entryIdx >= maxHold) {
          exitReason = `Max holding period: ${maxHold} trading days since entry reached`;
        }
        if (!exitReason) {
          const matched = exitSeries.filter((s) => conditionAt(s.c, i, s.left, s.right));
          if (matched.length > 0) {
            exitReason = `Exit rule matched: ${matched.map((m) => describeCondition(m.c)).join(" OR ")} (close ₹${close.toFixed(2)})`;
          }
        }
        if (exitReason) {
          inPosition = false;
          signals.push({ index: i, side: "SELL", reason: exitReason, values: {} });
        }
      }
      return signals;
    },
  };
}
