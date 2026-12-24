import { NextRequest, NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { AccountConflictError, EMAIL_PROOF_COOKIE, EMAIL_PROOF_TTL_SEC, ensureLocalUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Supabase Auth redirect target for email confirmation and password-reset
 * links. Exchanges the one-time code for a cookie session, mirrors the user
 * locally, then sends the browser to `next` (same-origin paths only).
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const rawNext = url.searchParams.get("next") ?? "";
  // Same-origin paths only. The origin check catches tricks like "/\evil.example",
  // which the URL parser resolves to a different host even though it starts
  // with a single slash.
  let next = "/onboarding";
  if (rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.includes("\\")) {
    try {
      if (new URL(rawNext, url.origin).origin === url.origin) next = rawNext;
    } catch {
      // malformed — keep the default
    }
  }

  const supabase = await createSupabaseServerClient();
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL("/login?error=auth_callback", url.origin));
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType });
    if (error) return NextResponse.redirect(new URL("/login?error=auth_callback", url.origin));
  }

  const { data } = await supabase.auth.getUser();
  if (data.user) {
    try {
      await ensureLocalUser(data.user);
    } catch (e) {
      if (!(e instanceof AccountConflictError)) throw e;
      // A reset link is how the owner proves the email is theirs, so let them
      // finish. The older account is attached once the new password is saved.
      if (next !== "/reset-password") {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        return NextResponse.redirect(new URL("/login?error=email_in_use", url.origin));
      }
    }
  }

  const res = NextResponse.redirect(new URL(next, url.origin));
  const proof = url.searchParams.get("proof");
  if (proof) {
    res.cookies.set(EMAIL_PROOF_COOKIE, proof, {
      httpOnly: true,
      sameSite: "lax",
      secure: url.protocol === "https:",
      path: "/api/auth/reset-password",
      maxAge: EMAIL_PROOF_TTL_SEC,
    });
  }
  return res;
}
