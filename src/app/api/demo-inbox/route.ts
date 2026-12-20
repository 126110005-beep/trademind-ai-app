import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/env";
import { enforceRateLimit, handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Demo inbox: ONLY available when DEMO_MODE=true. Surfaces the verification /
 * password-reset links for an email address so auth flows work end-to-end
 * with zero email credentials. This endpoint MUST be disabled in production
 * (it is: it refuses to run unless DEMO_MODE is explicitly true).
 */
const GET = handler(async (req: NextRequest) => {
  if (!isDemoMode()) {
    return jsonOk({ demo: false, items: [] });
  }
  enforceRateLimit(req, "demo-inbox", 30, 600);
  const email = req.nextUrl.searchParams.get("email")?.toLowerCase() ?? "";
  if (!email) return jsonOk({ demo: true, items: [] });
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return jsonOk({ demo: true, items: [] });
  const tokens = await prisma.verificationToken.findMany({
    where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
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
