import { getCandles, getQuotes, getMarketStatus, marketDataSourceText } from "@/lib/market/data";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INDEX_SYMBOLS = ["NIFTY50", "BANKNIFTY", "SENSEX"];

const GET = handler(async () => {
  const quotes = await getQuotes(INDEX_SYMBOLS);
  const out = [];
  for (const quote of quotes) {
    // 30-day sparkline from stored daily candles (real data by default).
    const { candles } = await getCandles(quote.symbol, { limit: 30 });
    out.push({
      ...quote,
      sparkline: candles.map((c) => ({ ts: c.ts, close: c.close })),
    });
  }
  return jsonOk({
    indices: out,
    market: getMarketStatus(),
    label: marketDataSourceText(),
    asOf: new Date().toISOString(),
  });
});

export { GET };
