import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureLocalUser } from "@/lib/auth/session";
import { signupSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { getEnv } from "@/lib/env";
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
  enforceRateLimit(req, "signup", 5, 3600);
  await assertCsrf(req);
  const body = await parseBody(req, signupSchema);
  const env = getEnv();

  // Legacy local accounts (not yet migrated) must not be claimed by a new
  // Supabase signup: they migrate on sign-in or via password reset instead.
  const existing = await prisma.user.findUnique({ where: { email: body.email } });
  if (existing && !existing.deletedAt && existing.passwordHash) {
    throw new ApiError(409, "EMAIL_EXISTS", "An account with this email already exists. Try signing in.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: body.email,
    password: body.password,
    options: {
      data: { name: body.name },
      emailRedirectTo: `${env.APP_URL}/auth/callback?next=/onboarding`,
    },
  });
  if (error) {
    throw new ApiError(400, "SIGNUP_FAILED", error.message || "Could not create account");
  }
  if (!data.user) {
    throw new ApiError(500, "SIGNUP_FAILED", "Could not create account");
  }
  // Supabase returns an empty identities array when the email already exists.
  if (data.user.identities && data.user.identities.length === 0) {
    throw new ApiError(409, "EMAIL_EXISTS", "An account with this email already exists. Try signing in.");
  }

  const local = await ensureLocalUser(data.user);
  if (!local || local.deletedAt) {
    throw new ApiError(409, "EMAIL_EXISTS", "An account with this email already exists. Try signing in.");
  }

  await audit({
    userId: local.id,
    category: "AUTH",
    action: "AUTH.SIGNUP",
    detail: { channel: "supabase" },
    ip: clientIp(req),
  });

  return jsonOk({
    ok: true,
    user: { id: local.id, email: local.email, name: local.name, emailVerified: local.emailVerified },
    needsVerification: !data.session,
    demo: false,
  });
});

export { POST };
