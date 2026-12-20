import { prisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/env";
import { demoInstrumentBySymbol, demoQuote } from "@/lib/market/demo-data";
import { handler, jsonOk } from "@/lib/http";
import { getMarketStatus } from "@/lib/market/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INDEX_SYMBOLS = ["NIFTY50", "BANKNIFTY", "SENSEX"];

const GET = handler(async () => {
  const out = [];
  for (const symbol of INDEX_SYMBOLS) {
    const inst = demoInstrumentBySymbol(symbol);
    const last = await prisma.candle.findFirst({ where: { symbol }, orderBy: { ts: "desc" } });
    if (!inst || !last) continue;
    const quote = demoQuote(inst, last.close);
    // 30-day sparkline for the index cards.
    const spark = await prisma.candle.findMany({
      where: { symbol },
      orderBy: { ts: "desc" },
      take: 30,
      select: { ts: true, close: true },
    });
    out.push({
      ...quote,
      sparkline: spark.map((s) => ({ ts: s.ts.toISOString().slice(0, 10), close: s.close })).reverse(),
    });
  }
  return jsonOk({
    indices: out,
    market: getMarketStatus(),
    label: isDemoMode() ? "Simulated demo data" : "Broker data",
    asOf: new Date().toISOString(),
  });
});

export { GET };
