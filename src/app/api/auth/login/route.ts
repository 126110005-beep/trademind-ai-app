import { NextRequest } from "next/server";
import { ensureLocalUser, migrateLegacyAuthAccount } from "@/lib/auth/session";
import { loginSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  ApiError,
  assertCsrf,
  clientIp,
  enforceRateLimit,
  handler,
  jsonOk,
  parseBody,
} from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  await enforceRateLimit(req, "login", 10, 300);
  await assertCsrf(req);
  const body = await parseBody(req, loginSchema);
  const ip = clientIp(req);

  const supabase = await createSupabaseServerClient();
  let attempt = await supabase.auth.signInWithPassword({
    email: body.email,
    password: body.password,
  });

  // Pre-Supabase accounts: verify the old password, create the Supabase Auth
  // user, then sign in again. Their app data is moved on first sync below.
  if (attempt.error || !attempt.data.user) {
    if (await migrateLegacyAuthAccount(body.email, body.password)) {
      attempt = await supabase.auth.signInWithPassword({
        email: body.email,
        password: body.password,
      });
    }
  }

  if (attempt.error || !attempt.data.user) {
    await audit({ category: "AUTH", action: "AUTH.LOGIN_FAILED", target: body.email.slice(0, 3) + "***", ip });
    if (attempt.error?.message?.toLowerCase().includes("email not confirmed")) {
      throw new ApiError(403, "EMAIL_UNVERIFIED", "Please verify your email first");
    }
    throw new ApiError(401, "BAD_CREDENTIALS", "Incorrect email or password");
  }

  const local = await ensureLocalUser(attempt.data.user).catch(async (e) => {
    // Do not leave a session behind that every other endpoint will refuse.
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    throw e;
  });
  if (!local || local.deletedAt) {
    await supabase.auth.signOut({ scope: "local" });
    throw new ApiError(403, "ACCOUNT_DELETED", "This account has been deleted");
  }

  await audit({ userId: local.id, category: "AUTH", action: "AUTH.LOGIN", ip });

  return jsonOk({
    ok: true,
    user: {
      id: local.id,
      email: local.email,
      name: local.name,
      emailVerified: local.emailVerified,
      riskAcknowledged: !!local.riskAcknowledgedAt,
    },
  });
});

export { POST };
