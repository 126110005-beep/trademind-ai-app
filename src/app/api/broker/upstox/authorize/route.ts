import { NextRequest, NextResponse } from "next/server";
import { isDemoMode } from "@/lib/env";
import { upstoxAuthorizeUrl } from "@/lib/market/upstox";
import { audit } from "@/lib/audit";
import { handler, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/broker/upstox/authorize — start the OAuth flow.
 * Demo mode returns an explanatory response instead of redirecting.
 */
const POST = handler(async () => {
  const user = await requireUser();

  if (isDemoMode()) {
    return NextResponse.json({
      demo: true,
      message:
        "Demo mode: there is no real broker connection. The MockBroker adapter provides the full order pipeline on simulated data. To connect Upstox, set UPSTOX_CLIENT_ID/SECRET/REDIRECT_URI and LIVE_TRADING_ENABLED=true in .env, then redeploy.",
    });
  }
  const url = upstoxAuthorizeUrl(crypto.randomUUID());
  if (!url) {
    return NextResponse.json(
      { error: { code: "NOT_CONFIGURED", message: "Upstox is not configured. Set UPSTOX_CLIENT_ID, UPSTOX_CLIENT_SECRET and UPSTOX_REDIRECT_URI in .env." } },
      { status: 400 }
    );
  }
  await audit({ userId: user.id, category: "BROKER", action: "BROKER.OAUTH_START" });
  return NextResponse.json({ authorizeUrl: url });
});

export { POST };
