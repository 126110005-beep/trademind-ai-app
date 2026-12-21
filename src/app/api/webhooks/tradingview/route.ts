import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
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

/**
 * TradingView alert webhook. TradingView cannot send custom headers, so the
 * per-user token travels in the query string:
 *   POST /api/webhooks/tradingview?token=<user webhook token>
 * Alert message JSON: {"symbol":"RELIANCE","side":"BUY","quantity":5,"id":"{{timenum}}"}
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

    const token =
      req.nextUrl.searchParams.get("token") ??
      (typeof body.token === "string" ? body.token : typeof body.secret === "string" ? body.secret : "");
    if (!token || token.length < 10) return fail(401, "UNAUTHORIZED", "Missing webhook token");

    const user = await prisma.user.findUnique({ where: { webhookToken: token } });
    if (!user || user.deletedAt) return fail(401, "UNAUTHORIZED", "Invalid webhook token");
    if (!user.emailVerified) return fail(403, "EMAIL_UNVERIFIED", "Verify your email before using the webhook");

    const limited = rateLimit(`tv-webhook:${user.id}`, 20, 60);
    if (!limited.ok) return fail(429, "RATE_LIMITED", "Too many webhook calls. Try again shortly.");

    const rawSymbol = String(body.symbol ?? "").trim().toUpperCase().replace(/^[A-Z]+:/, "").replace(/-EQ$/, "");
    const symbolCheck = symbolParamSchema.safeParse(rawSymbol);
    if (!symbolCheck.success) return fail(400, "SYMBOL_REQUIRED", "Alert JSON needs a valid symbol");
    const symbol = symbolCheck.data;

    const rawSide = String(body.side ?? body.action ?? body.order ?? "").trim().toUpperCase();
    const side = rawSide === "BUY" || rawSide === "LONG" ? "BUY" : rawSide === "SELL" || rawSide === "SHORT" ? "SELL" : null;
    if (!side) return fail(400, "SIDE_REQUIRED", 'Alert JSON needs "side": "BUY" or "SELL"');

    const product = String(body.product ?? "DELIVERY").toUpperCase() === "INTRADAY" ? "INTRADAY" : "DELIVERY";

    const instrument = await getInstrument(symbol);
    if (!instrument) return fail(400, "UNKNOWN_SYMBOL", `Unknown instrument ${symbol}`);

    const quote = (await getQuotes([symbol]))[0];
    const price = quote?.lastPrice ?? 0;

    const requestedQty = Number(body.quantity ?? body.qty ?? 0);
    let quantity = Number.isInteger(requestedQty) && requestedQty >= 1 && requestedQty <= 100000 ? requestedQty : 0;
    if (!quantity) quantity = await defaultPaperQuantity(user.id, symbol, side, price);
    if (quantity < 1) return fail(422, "ZERO_QUANTITY", "No size available (no funds, no holdings, or quantity below 1)");

    const alertId = body.id ?? body.orderId ?? (body.strategy as Record<string, unknown> | undefined)?.order_id;
    const idempotencyKey =
      typeof alertId === "string" || typeof alertId === "number"
        ? `tv-${user.id.slice(0, 8)}-${hashToken(`${user.id}:${String(alertId)}`).slice(0, 36)}`
        : `tv-${crypto.randomUUID().replace(/-/g, "").slice(0, 32)}`;

    const order = await placeOrder(
      sessionUserFromRow(user),
      { symbol, side, quantity, orderType: "MARKET", product, mode: "PAPER" },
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
    return NextResponse.json(
      {
        ok: true,
        orderId: order.id,
        status: order.status,
        symbol,
        side,
        quantity,
        avgFillPrice: order.avgFillPrice,
        message: "Paper order accepted",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    const domain = e as { status?: unknown; code?: unknown; message?: unknown };
    if (typeof domain.status === "number" && domain.status >= 400 && domain.status < 600 && typeof domain.message === "string") {
      return fail(domain.status, typeof domain.code === "string" ? domain.code : "ORDER_REJECTED", domain.message);
    }
    logger.error("tv_webhook_failed", { err: String(e) });
    return fail(500, "INTERNAL", "Webhook failed");
  }
}
