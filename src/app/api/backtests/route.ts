import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { runBacktest } from "@/lib/engine/backtest";
import { getStrategy } from "@/lib/engine/strategies";
import { getCandles } from "@/lib/market/data";
import { backtestSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { enforceRateLimit, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";
import { DEFAULT_FEE_CONFIG, type Candle } from "@/lib/engine/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  enforceRateLimit(req, "backtest", 20, 600);
  const user = await requireUser();
  const body = await parseBody(req, backtestSchema);

  if (body.strategyId !== "custom" && !getStrategy(body.strategyId)) {
    throw new Error(`Unknown strategy ${body.strategyId}`);
  }
  const isCustom = body.strategyId === "custom";
  const strategyDef = isCustom ? undefined : getStrategy(body.strategyId)!;
  const strategyName = isCustom ? "Custom Strategy" : strategyDef!.name;

  // Keep only finite numbers inside each strategy parameter's declared range.
  // The request schema accepts number|string|boolean; passing a string or
  // boolean straight into indicator maths produced NaN results.
  const numericParams: Record<string, number> = {};
  if (strategyDef) {
    for (const def of strategyDef.params) {
      const raw = (body.params as Record<string, unknown>)[def.key];
      const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
      if (Number.isFinite(n)) numericParams[def.key] = Math.min(def.max, Math.max(def.min, n));
    }
  }

  const [symbolData, benchData] = await Promise.all([
    getCandles(body.symbol, { limit: 1500 }),
    getCandles(body.config.benchmark, { limit: 1500 }).catch(() => ({ candles: [], source: "", missingBars: 0 })),
  ]);
  if (symbolData.candles.length < 60) {
    return jsonOk({ error: { code: "INSUFFICIENT_DATA", message: "Need at least 60 trading days of data for this symbol" } }, { status: 422 });
  }
  // Benchmark bars must line up date-for-date with the symbol bars. Yahoo
  // returns different ranges per ticker (e.g. a recently listed stock), and
  // index-based alignment compared unrelated dates in both the benchmark
  // curve and momentum-rotation signals.
  const benchmarkCandles =
    benchData.candles.length > 100
      ? alignBenchmarkToSymbol(symbolData.candles, benchData.candles)
      : undefined;

  const config = {
    ...DEFAULT_FEE_CONFIG,
    ...body.config,
    brokerage: { ...DEFAULT_FEE_CONFIG.brokerage, ...(body.config.brokerage ?? {}) },
    stt: { ...DEFAULT_FEE_CONFIG.stt, ...(body.config.stt ?? {}) },
    walkForward: { ...DEFAULT_FEE_CONFIG.walkForward, ...(body.config.walkForward ?? {}) },
    sensitivity: { ...DEFAULT_FEE_CONFIG.sensitivity, ...(body.config.sensitivity ?? {}) },
  };

  const runConfig = isCustom ? { ...config, sensitivity: { ...config.sensitivity, enabled: false } } : config;
  let result;
  try {
    result = runBacktest({
      strategyId: body.strategyId,
      symbol: body.symbol,
      label: body.label ?? `${strategyName} · ${body.symbol}`,
      candles: symbolData.candles,
      benchmarkCandles,
      params: isCustom ? {} : numericParams,
      config: runConfig,
      customRules: isCustom ? body.customRules : undefined,
      dataInfo: { source: symbolData.source, missingBars: symbolData.missingBars },
    });
  } catch (e) {
    return jsonOk({ error: { code: "BACKTEST_FAILED", message: (e as Error).message } }, { status: 422 });
  }

  const run = await prisma.backtestRun.create({
    data: {
      userId: user.id,
      label: result.label,
      strategyId: body.strategyId,
      paramsJson: JSON.stringify({ params: result.params, config, ...(body.customRules ? { customRules: body.customRules } : {}) }),
      status: "COMPLETED",
      resultsJson: JSON.stringify(result),
      warningsJson: JSON.stringify(result.warnings),
    },
  });
  await audit({
    userId: user.id,
    category: "BACKTEST",
    action: "BACKTEST.RUN",
    target: run.id,
    detail: { strategyId: body.strategyId, symbol: body.symbol },
  });

  return jsonOk({ runId: run.id, result }, { status: 201 });
});

function alignBenchmarkToSymbol(symbolCandles: Candle[], benchmark: Candle[]): Candle[] {
  const sorted = [...benchmark].sort((a, b) => a.ts.localeCompare(b.ts));
  const out: Candle[] = [];
  let j = 0;
  let current = sorted[0];
  for (const c of symbolCandles) {
    while (j < sorted.length && sorted[j].ts <= c.ts) {
      current = sorted[j];
      j++;
    }
    out.push({ ...current, ts: c.ts });
  }
  return out;
}

export { POST };
