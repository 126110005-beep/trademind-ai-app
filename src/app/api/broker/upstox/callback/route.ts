import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exchangeUpstoxToken } from "@/lib/market/upstox";
import { getSessionUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/log";
import { handler } from "@/lib/http";
import { safeEqual } from "@/lib/crypto";
import { persistUpstoxToken } from "@/lib/orders/broker-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/broker/upstox/callback?code=...&state=... — OAuth redirect target.
 * Exchanges the code for a token, encrypts it (AES-256-GCM) and stores only
 * the ciphertext. Secrets never appear in logs or responses.
 * The `state` parameter is verified against the HttpOnly cookie set at
 * authorize time (OAuth CSRF protection).
 */
const GET = handler(async (req: NextRequest) => {
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/broker", req.url));

  const clearState = { name: "tm_upstox_state", value: "", options: { path: "/", maxAge: 0 } };
  const redirect = (path: string) => {
    const res = NextResponse.redirect(new URL(path, req.url));
    res.cookies.set(clearState.name, clearState.value, clearState.options);
    return res;
  };

  const state = req.nextUrl.searchParams.get("state") ?? "";
  const expectedState = req.cookies.get("tm_upstox_state")?.value ?? "";
  if (!state || !expectedState || !safeEqual(state, expectedState)) {
    await audit({ userId: user.id, category: "BROKER", action: "BROKER.OAUTH_FAILED", detail: { reason: "state_mismatch" } });
    return redirect("/broker?error=state_mismatch");
  }

  const code = req.nextUrl.searchParams.get("code");
  if (!code) {
    await audit({ userId: user.id, category: "BROKER", action: "BROKER.OAUTH_FAILED", detail: { reason: "missing_code" } });
    return redirect("/broker?error=missing_code");
  }
  const token = await exchangeUpstoxToken(code);
  if (!token) {
    await audit({ userId: user.id, category: "BROKER", action: "BROKER.OAUTH_FAILED", detail: { reason: "exchange_failed" } });
    return redirect("/broker?error=exchange_failed");
  }
  await persistUpstoxToken(user.id, token.accessToken, token.expiresInDays);
  await audit({ userId: user.id, category: "BROKER", action: "BROKER.CONNECTED" });
  logger.info("broker_connected", { userId: user.id, broker: "UPSTOX" });
  return redirect("/broker?connected=1");
});

export { GET };
