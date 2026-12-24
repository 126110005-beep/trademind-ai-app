import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { forgotPasswordSchema } from "@/lib/validation";
import { getEnv } from "@/lib/env";
import { backfillSupabaseAccount, createEmailProof } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { assertCsrf, clientIp, enforceRateLimit, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  await enforceRateLimit(req, "forgot", 5, 3600);
  await assertCsrf(req);
  const { email } = await parseBody(req, forgotPasswordSchema);
  const env = getEnv();

  const user = await prisma.user.findUnique({ where: { email } });
  // Uniform response: never reveal whether the account exists.
  if (user && !user.deletedAt) {
    await backfillSupabaseAccount(user);
    const supabase = await createSupabaseServerClient();
    await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${env.APP_URL}/auth/callback?next=/reset-password&proof=${createEmailProof(user)}`,
    });
    await audit({
      userId: user.id,
      category: "AUTH",
      action: "AUTH.PASSWORD_RESET_REQUESTED",
      ip: clientIp(req),
    });
  }
  return jsonOk({
    ok: true,
    message: "If that email exists, a password reset link has been sent. Check your inbox.",
  });
});

export { POST };
