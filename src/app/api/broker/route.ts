import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { isDemoMode, getEnv } from "@/lib/env";
import { upstoxAuthorizeUrl } from "@/lib/market/upstox";
import { randomToken } from "@/lib/crypto";
import { handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  const conn = await prisma.brokerConnection.findUnique({ where: { userId: user.id } });
  const env = getEnv();
  const configured = !!(env.UPSTOX_CLIENT_ID && env.UPSTOX_CLIENT_SECRET);
  return jsonOk({
    demoMode: isDemoMode(),
    connection: conn
      ? {
          broker: conn.broker,
          status: conn.status,
          expiresAt: conn.expiresAt,
          lastConnectedAt: conn.lastConnectedAt,
          scopes: conn.scopes,
        }
      : null,
    upstoxConfigured: configured,
    // In demo mode there is nothing to connect — explain instead of redirect.
    authorizeUrl: configured && !isDemoMode() ? upstoxAuthorizeUrl(randomToken(12)) : null,
    permissions: [
      "Read market data (quotes, historical candles)",
      "Read portfolio (holdings, positions, funds)",
      "Place and cancel orders — ONLY after your explicit per-order confirmation",
    ],
    tokenPolicy:
      "Access tokens are obtained via Upstox's official OAuth login, encrypted with AES-256-GCM before storage, never logged, and expire daily (Upstox policy) — you will be asked to reconnect.",
  });
});

export { GET };
