import { getQuotes, getInstruments, getMarketStatus, marketDataSourceText } from "@/lib/market/data";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const instruments = await getInstruments(undefined, 200);
  const equities = instruments.filter((i) => !i.isIndex);
  const quotes = await getQuotes(equities.map((i) => i.symbol));
  const bySymbol = new Map(quotes.map((q) => [q.symbol, q]));
  const rows = [];
  for (const inst of equities) {
    const q = bySymbol.get(inst.symbol);
    if (!q) continue;
    rows.push({
      symbol: inst.symbol,
      name: inst.name,
      sector: inst.sector,
      lastPrice: q.lastPrice,
      changePct: q.changePct,
      ts: q.ts,
      source: q.source,
    });
  }
  const sorted = rows.slice().sort((a, b) => b.changePct - a.changePct);
  return jsonOk({
    gainers: sorted.slice(0, 5),
    losers: sorted.slice(-5).reverse(),
    market: getMarketStatus(),
    asOf: new Date().toISOString(),
    label: marketDataSourceText(),
  });
});

export { GET };
