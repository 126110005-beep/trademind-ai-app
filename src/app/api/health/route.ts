import { checkEnv, getEnv } from "@/lib/env";
import { getMarketStatus } from "@/lib/market/data";
import { prisma } from "@/lib/prisma";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const env = checkEnv();
  const config = env.ok ? getEnv() : null;
  let db = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = "error";
  }
  const healthy = env.ok && db === "ok";
  // Uptime checks and load balancers look at the status code, not the body.
  return jsonOk({
    status: healthy ? "healthy" : "degraded",
    config: env.ok ? "valid" : { errors: env.errors },
    database: db,
    demoMode: config?.DEMO_MODE ?? true,
    liveTradingEnabled: config?.LIVE_TRADING_ENABLED ?? false,
    market: getMarketStatus(),
    time: new Date().toISOString(),
  }, { status: healthy ? 200 : 503 });
});

export { GET };
