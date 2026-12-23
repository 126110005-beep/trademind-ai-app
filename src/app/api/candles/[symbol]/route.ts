import { NextRequest } from "next/server";
import { getCandles, getInstrument, getMarketStatus } from "@/lib/market/data";
import { candlesQuerySchema, symbolParamSchema } from "@/lib/validation";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const { symbol: raw } = await ctx.params;
  const symbol = symbolParamSchema.parse(raw);
  const q = candlesQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));

  const inst = await getInstrument(symbol);
  if (!inst) {
    return jsonOk({ error: { code: "NOT_FOUND", message: `Unknown instrument ${symbol}` } }, { status: 404 });
  }
  const { candles, source, missingBars } = await getCandles(symbol, {
    limit: q.limit,
    ...(q.from ? { from: q.from } : {}),
    ...(q.to ? { to: q.to } : {}),
  });

  let series = candles;
  if (q.timeframe === "1W") series = aggregate(candles, "week");
  if (q.timeframe === "1M") series = aggregate(candles, "month");

  return jsonOk({
    instrument: inst,
    candles: series,
    source,
    missingBars,
    market: getMarketStatus(),
    asOf: new Date().toISOString(),
  });
});

function aggregate(candles: { ts: string; open: number; high: number; low: number; close: number; volume: number }[], kind: "week" | "month") {
  const buckets = new Map<string, { ts: string; open: number; high: number; low: number; close: number; volume: number }>();
  for (const c of candles) {
    const d = new Date(c.ts);
    let key: string;
    if (kind === "week") {
      const day = d.getUTCDay();
      const monday = new Date(d);
      monday.setUTCDate(d.getUTCDate() - ((day + 6) % 7));
      key = monday.toISOString().slice(0, 10);
    } else {
      key = c.ts.slice(0, 7);
    }
    const b = buckets.get(key);
    if (!b) buckets.set(key, { ts: c.ts, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
    else {
      b.high = Math.max(b.high, c.high);
      b.low = Math.min(b.low, c.low);
      b.close = c.close;
      b.volume += c.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.ts.localeCompare(b.ts));
}

export { GET };
