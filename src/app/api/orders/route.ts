import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { orderSchema, orderStatusFilterSchema } from "@/lib/validation";
import { placeOrder, reconcileStuckOrders } from "@/lib/orders/service";
import { audit } from "@/lib/audit";
import { isLiveTradingEnabled } from "@/lib/env";
import { ApiError, assertCsrf, clientIp, enforceRateLimit, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  enforceRateLimit(req, "orders", 30, 60);
  const user = await requireUser();

  const idempotencyKey = req.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 64) {
    throw new ApiError(400, "IDEMPOTENCY_REQUIRED", "An Idempotency-Key header (8-64 chars) is required for every order submission");
  }

  const body = await parseBody(req, orderSchema);

  // Defence in depth: even if the UI allowed it, live orders are rejected at
  // the API unless the platform flag is set. Default is PAPER.
  const mode = body.mode === "LIVE" && isLiveTradingEnabled() ? "LIVE" : "PAPER";
  if (mode === "LIVE" && body.orderType !== "LIMIT") {
    throw new ApiError(422, "LIVE_LIMIT_ONLY", "Live orders must be LIMIT orders");
  }
  if (body.mode === "LIVE" && mode === "PAPER") {
    // Audited so a silent paper execution can never hide a LIVE request.
    await audit({
      userId: user.id,
      category: "ORDER",
      action: "ORDER.LIVE_DOWNGRADED",
      detail: { reason: "live_trading_disabled", symbol: body.symbol },
    });
  }

  const order = await placeOrder(
    user,
    {
      symbol: body.symbol,
      side: body.side,
      quantity: body.quantity,
      orderType: body.orderType,
      product: body.product,
      limitPrice: body.limitPrice,
      mode,
    },
    idempotencyKey,
    clientIp(req)
  );

  return jsonOk({
    order: {
      id: order.id,
      status: order.status,
      mode: order.mode,
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      orderType: order.orderType,
      product: order.product,
      limitPrice: order.limitPrice,
      avgFillPrice: order.avgFillPrice,
      filledQty: order.filledQty,
      charges: order.charges,
      estimatedValue: order.estimatedValue,
      brokerMessage: order.brokerMessage,
      createdAt: order.createdAt,
    },
  });
});

const GET = handler(async (req: NextRequest) => {
  const user = await requireUser();
  // Resolve stuck transient orders before listing (best-effort).
  await reconcileStuckOrders(user.id).catch(() => undefined);
  const status = req.nextUrl.searchParams.get("status");
  const statusFilter = status ? orderStatusFilterSchema.parse(status) : undefined;
  const orders = await prisma.order.findMany({
    where: { userId: user.id, ...(statusFilter ? { status: statusFilter } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { fills: true },
  });
  return jsonOk({
    orders: orders.map((o) => ({
      id: o.id,
      mode: o.mode,
      symbol: o.symbol,
      side: o.side,
      quantity: o.quantity,
      orderType: o.orderType,
      product: o.product,
      limitPrice: o.limitPrice,
      status: o.status,
      avgFillPrice: o.avgFillPrice,
      filledQty: o.filledQty,
      charges: o.charges,
      estimatedValue: o.estimatedValue,
      brokerMessage: o.brokerMessage,
      createdAt: o.createdAt,
      finalAt: o.finalAt,
      fills: o.fills.map((f) => ({ id: f.id, qty: f.quantity, price: f.price, at: f.at })),
    })),
  });
});

export { GET, POST };
