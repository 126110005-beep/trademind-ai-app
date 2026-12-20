import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";
import { rsi } from "@/lib/engine/indicators";
import { getCandles, getQuotes } from "@/lib/market/data";
import { processPendingPaperLimits } from "@/lib/orders/service";
import { handler, jsonOk } from "@/lib/http";
import { logger } from "@/lib/log";
import { safeEqual } from "@/lib/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Cron tick: alert evaluation + paper limit-order matching.
 * Protected by CRON_SECRET (Authorization: Bearer <CRON_SECRET>); fails closed when unset.
 * Wired to Vercel Cron every 5 minutes (see vercel.json) or GitHub Actions.
 */
const GET = handler(async (req: NextRequest) => {
  // Fail closed: the tick must never run without a configured secret.
  const secret = getEnv().CRON_SECRET;
  if (!secret) {
    return jsonOk({ error: { code: "CRON_NOT_CONFIGURED", message: "CRON_SECRET is not set on the server" } }, { status: 503 });
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) {
    return jsonOk({ error: { code: "UNAUTHORIZED", message: "Bad cron secret" } }, { status: 401 });
  }

  const filled = await processPendingPaperLimits();

  // Evaluate active alerts.
  const alerts = await prisma.alert.findMany({ where: { status: "ACTIVE" } });
  let triggered = 0;
  const bySymbol = new Map<string, typeof alerts>();
  for (const a of alerts) {
    const arr = bySymbol.get(a.symbol) ?? [];
    arr.push(a);
    bySymbol.set(a.symbol, arr);
  }
  for (const [symbol, group] of bySymbol) {
    const quotes = await getQuotes([symbol]);
    const price = quotes[0]?.lastPrice;
    let rsiVal: number | null = null;
    if (group.some((a) => a.kind.startsWith("RSI"))) {
      const { candles } = await getCandles(symbol, { limit: 200 });
      if (candles.length > 15) {
        const vals = rsi(candles.map((c) => c.close), 14);
        const last = vals[vals.length - 1];
        rsiVal = Number.isNaN(last) ? null : last;
      }
    }
    for (const alert of group) {
      let hit = false;
      let value = 0;
      if ((alert.kind === "PRICE_ABOVE" || alert.kind === "PRICE_BELOW") && price) {
        value = price;
        hit = alert.kind === "PRICE_ABOVE" ? price >= alert.threshold : price <= alert.threshold;
      } else if ((alert.kind === "RSI_ABOVE" || alert.kind === "RSI_BELOW") && rsiVal !== null) {
        value = rsiVal;
        hit = alert.kind === "RSI_ABOVE" ? rsiVal >= alert.threshold : rsiVal <= alert.threshold;
      }
      await prisma.alert.update({
        where: { id: alert.id },
        data: { lastCheckedAt: new Date(), ...(hit ? { status: "TRIGGERED", triggeredAt: new Date(), triggeredValue: value } : {}) },
      });
      if (hit) {
        triggered++;
        await prisma.notification.create({
          data: {
            userId: alert.userId,
            title: `Alert: ${alert.symbol}`,
            body: `${alert.kind === "PRICE_ABOVE" || alert.kind === "PRICE_BELOW" ? "Price" : "RSI(14)"} is ${value.toFixed(2)} — crossed your ${alert.kind.replace("_", " ").toLowerCase()} threshold of ${alert.threshold}.`,
          },
        });
      }
    }
  }

  logger.info("cron_tick", { filled, triggered });
  return jsonOk({ ok: true, paperLimitFills: filled, alertsTriggered: triggered });
});

export { GET };
