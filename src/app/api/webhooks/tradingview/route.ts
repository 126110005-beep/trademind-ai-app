import { NextRequest, NextResponse } from "next/server";
import type { Order } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sharedRateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/log";
import { hashToken } from "@/lib/crypto";
import { getInstrument, getQuotes } from "@/lib/market/data";
import { placeOrder } from "@/lib/orders/service";
import { defaultPaperQuantity, sessionUserFromRow } from "@/lib/strategies/auto";
import { symbolParamSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function fail(status: number, code: string, message: string) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

function orderResponse(order: Order, duplicate: boolean) {
  return NextResponse.json(
    {
      ok: true,
      duplicate,
      orderId: order.id,
      status: order.status,
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      avgFillPrice: order.avgFillPrice,
      message: duplicate
        ? "This alert id was already handled, so no new order was placed"
        : "Paper order accepted",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

const MAX_QUANTITY = 100000;

/** undefined = no quantity sent; null = sent but not a usable whole number. */
function parseQuantity(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null) return undefined;
  // TradingView placeholders such as {{strategy.order.contracts}} arrive as text.
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d+(\.0+)?$/.test(raw.trim()) ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_QUANTITY ? n : null;
}

/**
 * TradingView alert webhook. Put the per-user token in the JSON body because
 * URL query strings are commonly retained in request logs.
 * Always places PAPER orders only; all normal risk checks apply.
 */
export async function POST(req: NextRequest) {
  try {
    const raw = await req.text().catch(() => "");
    let body: Record<string, unknown> = {};
    try {
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
    } catch {
      body = {};
    }

    const bearerToken = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const token = bearerToken ??
      (typeof body.token === "string" ? body.token : typeof body.secret === "string" ? body.secret : "");
    if (!token || token.length < 10) return fail(401, "UNAUTHORIZED", "Missing webhook token");

    const user = await prisma.user.findUnique({ where: { webhookToken: hashToken(token) } });
    if (!user || user.deletedAt) return fail(401, "UNAUTHORIZED", "Invalid webhook token");
    if (!user.emailVerified) return fail(403, "EMAIL_UNVERIFIED", "Verify your email before using the webhook");

    const limited = await sharedRateLimit(`tv-webhook:${user.id}`, 20, 60);
    if (!limited.ok) return fail(429, "RATE_LIMITED", "Too many webhook calls. Try again shortly.");

    const rawSymbol = String(body.symbol ?? "").trim().toUpperCase().replace(/^[A-Z]+:/, "").replace(/-EQ$/, "");
    const symbolCheck = symbolParamSchema.safeParse(rawSymbol);
    if (!symbolCheck.success) return fail(400, "SYMBOL_REQUIRED", "Alert JSON needs a valid symbol");
    const symbol = symbolCheck.data;

    const rawSide = String(body.side ?? body.action ?? body.order ?? "").trim().toUpperCase();
    const side = rawSide === "BUY" || rawSide === "LONG" ? "BUY" : rawSide === "SELL" || rawSide === "SHORT" ? "SELL" : null;
    if (!side) return fail(400, "SIDE_REQUIRED", 'Alert JSON needs "side": "BUY" or "SELL"');

    const product = String(body.product ?? "DELIVERY").toUpperCase() === "INTRADAY" ? "INTRADAY" : "DELIVERY";

    // Never guess a size: falling back to the default would turn a typo or an
    // unfilled placeholder into the largest order the user's limits allow.
    const requestedQty = parseQuantity(body.quantity ?? body.qty);
    if (requestedQty === null) {
      return fail(400, "INVALID_QUANTITY", `"quantity" must be a whole number from 1 to ${MAX_QUANTITY}. Leave it out to use the default size.`);
    }

    const instrument = await getInstrument(symbol);
    if (!instrument) return fail(400, "UNKNOWN_SYMBOL", `Unknown instrument ${symbol}`);

    const alertId = body.id ?? body.orderId ?? (body.strategy as Record<string, unknown> | undefined)?.order_id;
    const idempotencyKey =
      typeof alertId === "string" || typeof alertId === "number"
        ? `tv-${user.id.slice(0, 8)}-${hashToken(`${user.id}:${String(alertId)}`).slice(0, 36)}`
        : `tv-${crypto.randomUUID().replace(/-/g, "").slice(0, 32)}`;

    // The same alert delivered twice must not trade twice. A different alert
    // that reuses the id is a mistake in the alert message, so say so.
    const earlier = await prisma.order.findUnique({ where: { idempotencyKey } });
    if (earlier) {
      if (
        earlier.symbol !== symbol ||
        earlier.side !== side ||
        earlier.product !== product ||
        (requestedQty !== undefined && earlier.quantity !== requestedQty)
      ) {
        return fail(409, "ALERT_ID_REUSED", 'This alert id was already used for a different order. Use "id": "{{timenow}}" so every alert has its own id.');
      }
      return orderResponse(earlier, true);
    }

    let quantity = requestedQty;
    if (quantity === undefined) {
      const quote = (await getQuotes([symbol]))[0];
      quantity = await defaultPaperQuantity(user.id, symbol, side, quote?.lastPrice ?? 0);
      if (quantity < 1) return fail(422, "ZERO_QUANTITY", "No size available (no funds, no holdings, or the price is above your order limit)");
    }

    const order = await placeOrder(
      sessionUserFromRow(user),
      { symbol, side, quantity, orderType: "MARKET", product, mode: "PAPER", automated: true },
      idempotencyKey,
      "tradingview-webhook"
    );
    await audit({
      userId: user.id,
      category: "STRATEGY",
      action: "STRATEGY.TV_WEBHOOK",
      target: symbol,
      detail: { side, qty: quantity, orderId: order.id },
    });
    return orderResponse(order, false);
  } catch (e) {
    const domain = e as { status?: unknown; code?: unknown; message?: unknown };
    if (typeof domain.status === "number" && domain.status >= 400 && domain.status < 600 && typeof domain.message === "string") {
      return fail(domain.status, typeof domain.code === "string" ? domain.code : "ORDER_REJECTED", domain.message);
    }
    logger.error("tv_webhook_failed", { err: String(e) });
    return fail(500, "INTERNAL", "Webhook failed");
  }
}
