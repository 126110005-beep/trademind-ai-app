import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exchangeUpstoxToken } from "@/lib/market/upstox";
import { getSessionUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/log";
import { handler } from "@/lib/http";
import { persistUpstoxToken } from "@/lib/orders/broker-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/broker/upstox/callback?code=... — OAuth redirect target.
 * Exchanges the code for a token, encrypts it (AES-256-GCM) and stores only
 * the ciphertext. Secrets never appear in logs or responses.
 */
const GET = handler(async (req: NextRequest) => {
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/broker", req.url));
  const code = req.nextUrl.searchParams.get("code");
  if (!code) {
    await audit({ userId: user.id, category: "BROKER", action: "BROKER.OAUTH_FAILED", detail: { reason: "missing_code" } });
    return NextResponse.redirect(new URL("/broker?error=missing_code", req.url));
  }
  const token = await exchangeUpstoxToken(code);
  if (!token) {
    await audit({ userId: user.id, category: "BROKER", action: "BROKER.OAUTH_FAILED", detail: { reason: "exchange_failed" } });
    return NextResponse.redirect(new URL("/broker?error=exchange_failed", req.url));
  }
  await persistUpstoxToken(user.id, token.accessToken, token.expiresInDays);
  await audit({ userId: user.id, category: "BROKER", action: "BROKER.CONNECTED" });
  logger.info("broker_connected", { userId: user.id, broker: "UPSTOX" });
  return NextResponse.redirect(new URL("/broker?connected=1", req.url));
});

export { GET };
