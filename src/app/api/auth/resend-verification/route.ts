import { NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApiError, assertCsrf, enforceRateLimit, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "resend-verification", 3, 3600);
  await assertCsrf(req);
  const user = await requireUser({ requireVerified: false });

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: user.email,
    options: { emailRedirectTo: `${getEnv().APP_URL}/auth/callback?next=/onboarding` },
  });
  if (error && !/already confirmed/i.test(error.message)) {
    throw new ApiError(429, "RESEND_FAILED", error.message || "Could not send verification email");
  }
  return jsonOk({ ok: true, demo: false });
});

export { POST };
