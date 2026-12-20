/* eslint-disable no-console */
import { PrismaClient } from "@prisma/client";
import { DEMO_INSTRUMENTS, generateDemoCandles } from "../src/lib/market/demo-data";
import { fetchYahooCandles } from "../src/lib/market/yahoo";

/**
 * Seeds the universe: instruments + ~5 years of daily OHLCV candles per symbol.
 *
 * Default: REAL NSE data from Yahoo Finance (free, no API key), labelled
 * YAHOO_LIVE. Set DATA_SOURCE=demo to seed the deterministic simulated
 * dataset (DEMO_SIMULATED) instead. Safe to re-run.
 */
const prisma = new PrismaClient();
const useDemo = process.env.DATA_SOURCE === "demo";
const SOURCE = useDemo ? "DEMO_SIMULATED" : "YAHOO_LIVE";

async function seedInstrument(symbol: string) {
  const inst = DEMO_INSTRUMENTS.find((i) => i.symbol === symbol)!;
  await prisma.instrument.upsert({
    where: { symbol: inst.symbol },
    create: {
      symbol: inst.symbol,
      name: inst.name,
      exchange: inst.exchange,
      sector: inst.sector,
      isIndex: inst.isIndex,
      lotSize: 1,
      tickSize: 0.05,
      dataSource: SOURCE,
    },
    update: {
      name: inst.name,
      exchange: inst.exchange,
      sector: inst.sector,
      isIndex: inst.isIndex,
      dataSource: SOURCE,
    },
  });

  let candles;
  try {
    candles = useDemo ? generateDemoCandles(inst) : await fetchYahooCandles(inst.symbol);
  } catch (e) {
    console.warn(`  ! ${inst.symbol}: fetch failed (${(e as Error).message}) — skipped`);
    return;
  }
  if (candles.length === 0) {
    console.warn(`  ! ${inst.symbol}: no candles returned — skipped`);
    return;
  }

  const lastDate = candles[candles.length - 1].ts;
  const existing = await prisma.candle.findFirst({
    where: { symbol: inst.symbol },
    orderBy: { ts: "desc" },
  });
  if (
    existing &&
    existing.source === SOURCE &&
    existing.ts.toISOString().slice(0, 10) === lastDate
  ) {
    return; // already up to date
  }

  await prisma.candle.deleteMany({ where: { symbol: inst.symbol } });
  const rows = candles.map((c) => ({
    symbol: inst.symbol,
    ts: new Date(c.ts + "T00:00:00.000Z"),
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    source: SOURCE,
  }));
  // chunked createMany to stay within SQLite parameter limits
  for (let i = 0; i < rows.length; i += 500) {
    await prisma.candle.createMany({ data: rows.slice(i, i + 500) });
  }
}

async function main() {
  console.log(
    useDemo
      ? "Seeding demo instruments + simulated candles (DEMO_SIMULATED)…"
      : "Seeding instruments + real NSE daily candles from Yahoo Finance (YAHOO_LIVE)…"
  );
  const symbols = DEMO_INSTRUMENTS.map((i) => i.symbol);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= symbols.length) return;
      await seedInstrument(symbols[i]);
      done++;
      if (done % 10 === 0 || done === symbols.length) {
        console.log(`  ${done}/${symbols.length} symbols done`);
      }
    }
  };
  await Promise.all(Array.from({ length: 3 }, () => worker()));
  console.log(`Seed complete: all data labelled ${SOURCE}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
