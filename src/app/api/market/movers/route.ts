import { prisma } from "@/lib/prisma";
import { demoInstrumentBySymbol, demoQuote, DEMO_INSTRUMENTS } from "@/lib/market/demo-data";
import { handler, jsonOk } from "@/lib/http";
import { getMarketStatus } from "@/lib/market/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const rows = [];
  for (const inst of DEMO_INSTRUMENTS) {
    if (inst.isIndex) continue;
    const last = await prisma.candle.findFirst({ where: { symbol: inst.symbol }, orderBy: { ts: "desc" } });
    if (!last) continue;
    const q = demoQuote(inst, last.close);
    const prev = await prisma.candle.findFirst({
      where: { symbol: inst.symbol, ts: { lt: last.ts } },
      orderBy: { ts: "desc" },
    });
    const dayChangePct = prev ? ((q.lastPrice - prev.close) / prev.close) * 100 : q.changePct;
    rows.push({ symbol: inst.symbol, name: inst.name, sector: inst.sector, lastPrice: q.lastPrice, changePct: dayChangePct, ts: q.ts, source: q.source });
  }
  const sorted = rows.slice().sort((a, b) => b.changePct - a.changePct);
  return jsonOk({
    gainers: sorted.slice(0, 5),
    losers: sorted.slice(-5).reverse(),
    market: getMarketStatus(),
    asOf: new Date().toISOString(),
    label: "Simulated demo data",
  });
});

export { GET };
