import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { getEnv } from "@/lib/env";
import { donchian, rsi, sma } from "@/lib/engine/indicators";
import { getCandles, getQuotes } from "@/lib/market/data";
import { processPendingPaperLimits, reconcileStuckOrders } from "@/lib/orders/service";
import { runAutoPaperStrategies } from "@/lib/strategies/auto";
import { pruneRateLimitCounters } from "@/lib/rate-limit";
import { notifyUser } from "@/lib/notify";
import { handler, jsonOk } from "@/lib/http";
import { logger } from "@/lib/log";
import { safeEqual } from "@/lib/crypto";
import type { Alert } from "@/lib/db-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface SymbolMarket {
  price?: number;
  rsiVal?: number | null;
  prevClose?: number;
  lastClose?: number;
  prevSma200?: number;
  lastSma200?: number;
  high52?: number;
}

function evaluateAlert(
  alert: Alert,
  m: SymbolMarket
): { hit: boolean; value: number; message: string } {
  const th = alert.threshold;
  switch (alert.kind) {
    case "PRICE_ABOVE":
    case "PRICE_BELOW": {
      if (m.price === undefined) return { hit: false, value: 0, message: "" };
      const hit = alert.kind === "PRICE_ABOVE" ? m.price >= th : m.price <= th;
      return {
        hit,
        value: m.price,
        message: `Price is ₹${m.price.toFixed(2)} — crossed your ${alert.kind === "PRICE_ABOVE" ? "above" : "below"} threshold of ₹${th}.`,
      };
    }
    case "RSI_ABOVE":
    case "RSI_BELOW": {
      if (m.rsiVal === undefined || m.rsiVal === null) return { hit: false, value: 0, message: "" };
      const hit = alert.kind === "RSI_ABOVE" ? m.rsiVal >= th : m.rsiVal <= th;
      return {
        hit,
        value: m.rsiVal,
        message: `RSI(14) is ${m.rsiVal.toFixed(2)} — crossed your ${alert.kind === "RSI_ABOVE" ? "above" : "below"} threshold of ${th}.`,
      };
    }
    case "SMA200_CROSS_ABOVE":
    case "SMA200_CROSS_BELOW": {
      const { prevClose, lastClose, prevSma200, lastSma200 } = m;
      if (
        prevClose === undefined ||
        lastClose === undefined ||
        prevSma200 === undefined ||
        lastSma200 === undefined
      ) {
        return { hit: false, value: 0, message: "" };
      }
      const hit =
        alert.kind === "SMA200_CROSS_ABOVE"
          ? prevClose <= prevSma200 && lastClose > lastSma200
          : prevClose >= prevSma200 && lastClose < lastSma200;
      return {
        hit,
        value: lastClose,
        message: `Close ₹${lastClose.toFixed(2)} crossed ${alert.kind === "SMA200_CROSS_ABOVE" ? "above" : "below"} its 200-day average (₹${lastSma200.toFixed(2)}).`,
      };
    }
    case "HIGH_52W_BREAKOUT": {
      if (m.high52 === undefined || m.lastClose === undefined) return { hit: false, value: 0, message: "" };
      const hit = m.lastClose > m.high52;
      return {
        hit,
        value: m.lastClose,
        message: `Close ₹${m.lastClose.toFixed(2)} broke above the prior 52-week high (₹${m.high52.toFixed(2)}).`,
      };
    }
  }
}

/**
 * Cron tick: alert evaluation + paper limit-order matching + auto paper
 * strategies. Protected by CRON_SECRET (Authorization: Bearer <CRON_SECRET>);
 * fails closed when unset. Wired to Vercel Cron (daily on Hobby, see
 * vercel.json) or any external scheduler.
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

  // A quote failure must not abort the rest of the tick.
  let filled = 0;
  try {
    filled = await processPendingPaperLimits();
  } catch (e) {
    logger.error("paper_limit_match_failed", { err: String(e) });
  }

  // Reconcile stuck transient orders and live resting orders for every
  // affected user (paper + live).
  const staleBefore = new Date(Date.now() - 60_000);
  const stuckRows = await orm.Order.where((m) =>
    and(
      m.createdAt.lt(staleBefore),
      or(
        m.status.in(["PENDING_SUBMIT", "SUBMITTED"]),
        and(m.mode.eq("LIVE"), m.status.in(["ACCEPTED", "PARTIALLY_FILLED"]))
      )
    )
  )
    .select("userId")
    .limit(500)
    .all();
  // One entry per user, at most 100 users per tick.
  const stuckUsers = [...new Set(stuckRows.map((r) => r.userId))].slice(0, 100).map((userId) => ({ userId }));
  let reconciled = 0;
  for (const { userId } of stuckUsers) {
    reconciled += await reconcileStuckOrders(userId).catch(() => 0);
  }

  // Evaluate active alerts.
  const alerts = await orm.Alert.where({ status: "ACTIVE" }).all();
  let triggered = 0;
  const bySymbol = new Map<string, Alert[]>();
  for (const a of alerts) {
    const arr = bySymbol.get(a.symbol) ?? [];
    arr.push(a);
    bySymbol.set(a.symbol, arr);
  }
  for (const [symbol, group] of bySymbol) {
    const m: SymbolMarket = {};
    try {
      const quotes = await getQuotes([symbol]);
      m.price = quotes[0]?.lastPrice;
    } catch {
      // quote failure: price alerts simply do not trigger this tick
    }
    const needsCandles = group.some((a) => a.kind !== "PRICE_ABOVE" && a.kind !== "PRICE_BELOW");
    if (needsCandles) {
      try {
        const { candles } = await getCandles(symbol, { limit: 300 });
        const closes = candles.map((c) => c.close);
        const n = closes.length;
        if (n >= 2) {
          m.prevClose = closes[n - 2];
          m.lastClose = closes[n - 1];
        }
        if (group.some((a) => a.kind === "RSI_ABOVE" || a.kind === "RSI_BELOW") && n > 15) {
          const vals = rsi(closes, 14);
          const last = vals[n - 1];
          m.rsiVal = Number.isNaN(last) ? null : last;
        }
        if (
          group.some((a) => a.kind === "SMA200_CROSS_ABOVE" || a.kind === "SMA200_CROSS_BELOW") &&
          n >= 202
        ) {
          const vals = sma(closes, 200);
          const prev = vals[n - 2];
          const last = vals[n - 1];
          if (!Number.isNaN(prev) && !Number.isNaN(last)) {
            m.prevSma200 = prev;
            m.lastSma200 = last;
          }
        }
        if (group.some((a) => a.kind === "HIGH_52W_BREAKOUT") && n > 253) {
          const upper = donchian(candles, 252).upper;
          const last = upper[n - 1];
          if (!Number.isNaN(last)) m.high52 = last;
        }
      } catch {
        // candle failure: indicator alerts simply do not trigger this tick
      }
    }

    for (const alert of group) {
      const { hit, value, message } = evaluateAlert(alert, m);
      // The user may have cancelled the alert since it was read.
      const count = (await orm.Alert.where({ id: alert.id, status: "ACTIVE" }).updateAll({ lastCheckedAt: new Date(), ...(hit ? { status: "TRIGGERED", triggeredAt: new Date(), triggeredValue: value } : {}) })).length;
      if (hit && count > 0) {
        triggered++;
        await notifyUser(alert.userId, `Alert: ${alert.symbol}`, message);
      }
    }
  }

  // Auto paper trading on the latest completed daily candle.
  let autoPaper: { evaluated: number; orders: number; skipped: number; errors: number } | null = null;
  try {
    autoPaper = await runAutoPaperStrategies();
  } catch (e) {
    logger.error("auto_paper_run_failed", { err: String(e) });
  }

  await pruneRateLimitCounters().catch((e) => logger.error("rate_limit_prune_failed", { err: String(e) }));

  logger.info("cron_tick", { filled, triggered, reconciled, autoPaper });
  return jsonOk({ ok: true, paperLimitFills: filled, alertsTriggered: triggered, reconciled, autoPaper });
});

export { GET };
