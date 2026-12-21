import { NextRequest } from "next/server";
import { changePasswordSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApiError, assertCsrf, clientIp, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const sessionUser = await requireUser();
  const body = await parseBody(req, changePasswordSchema);
  const supabase = await createSupabaseServerClient();

  // Re-authenticate with the current password before changing it.
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: sessionUser.email,
    password: body.currentPassword,
  });
  if (reauthError) throw new ApiError(422, "BAD_PASSWORD", "Current password is incorrect");

  const { error } = await supabase.auth.updateUser({ password: body.newPassword });
  if (error) throw new ApiError(422, "PASSWORD_UPDATE_FAILED", error.message || "Could not update password");

  await audit({
    userId: sessionUser.id,
    category: "ACCOUNT",
    action: "ACCOUNT.PASSWORD_CHANGED",
    ip: clientIp(req),
  });
  return jsonOk({ ok: true });
});

export { POST };
