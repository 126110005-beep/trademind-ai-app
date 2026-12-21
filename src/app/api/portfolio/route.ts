import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/env";
import { getQuotes, getMarketStatus } from "@/lib/market/data";
import { reconcileStuckOrders } from "@/lib/orders/service";
import { handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  // Resolve stuck transient orders before valuing the portfolio (best-effort).
  await reconcileStuckOrders(user.id).catch(() => undefined);
  const account = await prisma.portfolioAccount.findUnique({ where: { userId: user.id } });
  const positions = await prisma.position.findMany({ where: { userId: user.id } });
  const orders = await prisma.order.findMany({
    where: { userId: user.id, status: { in: ["PENDING_SUBMIT", "SUBMITTED", "ACCEPTED", "PARTIALLY_FILLED"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const recentFills = await prisma.fill.findMany({
    where: { userId: user.id },
    orderBy: { at: "desc" },
    take: 20,
    include: { order: { select: { symbol: true, side: true, mode: true } } },
  });

  const symbols = [...new Set(positions.filter((p) => p.quantity !== 0).map((p) => p.symbol))];
  const quotes = symbols.length ? await getQuotes(symbols) : [];
  const qMap = new Map(quotes.map((q) => [q.symbol, q]));

  const valued = positions
    .filter((p) => p.quantity !== 0)
    .map((p) => {
      const last = qMap.get(p.symbol)?.lastPrice ?? p.avgPrice;
      const unrealized = (last - p.avgPrice) * p.quantity;
      const invested = p.avgPrice * Math.abs(p.quantity);
      return {
        id: p.id,
        symbol: p.symbol,
        product: p.product,
        quantity: p.quantity,
        avgPrice: p.avgPrice,
        lastPrice: last,
        invested,
        currentValue: last * p.quantity,
        unrealizedPnl: unrealized,
        unrealizedPct: invested > 0 ? (unrealized / invested) * 100 : 0,
        realizedPnl: p.realizedPnl,
      };
    });

  const instruments = await prisma.instrument.findMany({ where: { symbol: { in: symbols } } });
  const sectorMap = new Map(instruments.map((i) => [i.symbol, i.sector]));
  const sectorExposure: Record<string, number> = {};
  for (const p of valued) {
    const sector = sectorMap.get(p.symbol) ?? "Other";
    sectorExposure[sector] = (sectorExposure[sector] ?? 0) + Math.abs(p.currentValue);
  }

  const investedTotal = valued.reduce((a, p) => a + p.currentValue, 0);
  const cash = account?.cash ?? 0;

  return jsonOk({
    cash,
    investedValue: investedTotal,
    totalValue: cash + investedTotal,
    startingCash: account?.startingCash ?? 1000000,
    unrealizedPnl: valued.reduce((a, p) => a + p.unrealizedPnl, 0),
    realizedPnl: positions.reduce((a, p) => a + p.realizedPnl, 0),
    positions: valued,
    sectorExposure,
    openOrders: orders.map((o) => ({
      id: o.id, symbol: o.symbol, side: o.side, quantity: o.quantity,
      orderType: o.orderType, limitPrice: o.limitPrice, status: o.status, mode: o.mode, createdAt: o.createdAt,
    })),
    recentFills: recentFills.map((f) => ({
      id: f.id, symbol: f.order.symbol, side: f.order.side, mode: f.order.mode,
      qty: f.quantity, price: f.price, at: f.at,
    })),
    lastReconciledAt: account?.lastReconciledAt,
    market: getMarketStatus(),
    demoMode: isDemoMode(),
    asOf: new Date().toISOString(),
  });
});

export { GET };
