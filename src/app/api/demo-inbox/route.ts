import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { and } from "@prisma/orm-postgres/orm-client";
import { isDemoMode } from "@/lib/env";
import { enforceRateLimit, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Demo inbox metadata: ONLY available when DEMO_MODE=true. It exposes status
 * for legacy local verification/reset tokens, never token values or links.
 * Supabase Auth confirmation and recovery links are delivered by Supabase.
 */
const GET = handler(async (req: NextRequest) => {
  if (!isDemoMode()) {
    return jsonOk({ demo: false, items: [] });
  }
  const user = await requireUser({ requireVerified: false });
  await enforceRateLimit(req, "demo-inbox", 30, 600);
  const email = req.nextUrl.searchParams.get("email")?.toLowerCase() ?? "";
  if (!email || email !== user.email.toLowerCase()) {
    return jsonOk({ demo: true, items: [] });
  }
  const tokens = await orm.VerificationToken.where((m) =>
    and(m.userId.eq(user.id), m.usedAt.isNull(), m.expiresAt.gt(new Date()))
  )
    .orderBy((m) => m.createdAt.desc())
    .limit(5)
    .all();
  // We cannot reconstruct the original random tokens (only hashes are kept),
  // so for DEMO purposes links are re-issued deterministically per row id is
  // not possible — instead we report purposes; the signup/forgot flows return
  // the fresh link directly in demo mode.
  return jsonOk({
    demo: true,
    items: tokens.map((t) => ({
      purpose: t.purpose,
      createdAt: t.createdAt,
      expiresAt: t.expiresAt,
      note: "The full link was shown after signup / forgot-password (demo mode does not send email).",
    })),
  });
});

export { GET };
