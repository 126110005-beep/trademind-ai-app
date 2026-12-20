/* eslint-disable no-console */
import { PrismaClient } from "@prisma/client";
import { DEMO_INSTRUMENTS, generateDemoCandles } from "../src/lib/market/demo-data";

/**
 * Seeds the demo universe: instruments + ~4.2 years of daily OHLCV candles
 * per symbol, all deterministically generated and labelled DEMO_SIMULATED.
 * Zero credentials required. Safe to re-run (upserts).
 */
const prisma = new PrismaClient();

async function main() {
  console.log("Seeding demo instruments…");
  for (const inst of DEMO_INSTRUMENTS) {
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
        dataSource: "DEMO_SIMULATED",
      },
      update: { name: inst.name, exchange: inst.exchange, sector: inst.sector, isIndex: inst.isIndex },
    });
  }

  console.log(`Seeding ${DEMO_INSTRUMENTS.length} × ~1050 daily candles (deterministic simulated data)…`);
  let count = 0;
  for (const inst of DEMO_INSTRUMENTS) {
    const candles = generateDemoCandles(inst);
    const rows = candles.map((c) => ({
      symbol: inst.symbol,
      ts: new Date(c.ts + "T00:00:00.000Z"),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      source: "DEMO_SIMULATED",
    }));
    // chunked createMany to stay within SQLite parameter limits
    for (let i = 0; i < rows.length; i += 500) {
      await prisma.candle.createMany({ data: rows.slice(i, i + 500) });
    }
    count++;
    if (count % 15 === 0) console.log(`  ${count}/${DEMO_INSTRUMENTS.length} symbols done`);
  }
  console.log("Seed complete: all data labelled DEMO_SIMULATED.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
