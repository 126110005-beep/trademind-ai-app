import { checkEnv, isDemoMode, getEnv } from "@/lib/env";
import { getMarketStatus } from "@/lib/market/data";
import { prisma } from "@/lib/prisma";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const env = checkEnv();
  let db = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = "error";
  }
  return jsonOk({
    status: env.ok && db === "ok" ? "healthy" : "degraded",
    config: env.ok ? "valid" : { errors: env.errors },
    database: db,
    demoMode: isDemoMode(),
    liveTradingEnabled: (() => {
      try {
        return getEnv().LIVE_TRADING_ENABLED;
      } catch {
        return false;
      }
    })(),
    market: getMarketStatus(),
    time: new Date().toISOString(),
  });
});

export { GET };
