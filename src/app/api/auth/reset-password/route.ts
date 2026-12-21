import { NextRequest } from "next/server";
import { ensureLocalUser } from "@/lib/auth/session";
import { resetPasswordSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApiError, assertCsrf, enforceRateLimit, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  enforceRateLimit(req, "reset", 10, 3600);
  await assertCsrf(req);
  const { password } = await parseBody(req, resetPasswordSchema);

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    throw new ApiError(400, "RESET_LINK_INVALID", "Open the reset link from your email again");
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    throw new ApiError(400, "RESET_FAILED", error.message || "Could not update password");
  }

  const local = await ensureLocalUser(userData.user);
  await audit({
    userId: local?.id,
    category: "AUTH",
    action: "AUTH.PASSWORD_RESET",
    ip: undefined,
  });
  // Sign out of the recovery session so the user signs in with the new password.
  await supabase.auth.signOut({ scope: "local" });

  return jsonOk({ ok: true });
});

export { POST };
