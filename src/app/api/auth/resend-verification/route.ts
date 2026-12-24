import { NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resendVerificationSchema } from "@/lib/validation";
import { logger } from "@/lib/log";
import { assertCsrf, enforceRateLimit, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  await enforceRateLimit(req, "resend-verification", 3, 3600);
  await assertCsrf(req);
  const { email } = await parseBody(req, resendVerificationSchema);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${getEnv().APP_URL}/auth/callback?next=/onboarding` },
  });
  if (error) {
    logger.warn("verification_resend_failed", { code: error.code ?? "unknown" });
  }
  return jsonOk({
    ok: true,
    message: "If the account is awaiting verification, a new link will be sent.",
  });
});

export { POST };
