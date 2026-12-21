import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * 1. Refreshes the Supabase Auth session cookies on every request so
 *    Server Components always see an up-to-date session.
 * 2. Issues a CSRF cookie to any visitor who lacks one (anonymous signup/login
 *    need it before they ever have a session). The double-submit check in
 *    assertCsrf() then validates the echoed header on mutating requests.
 */
export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseKey) {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          cookiesToSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    });
    await supabase.auth.getUser();
  }

  if (!req.cookies.get("tm_csrf")) {
    const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
    res.cookies.set("tm_csrf", token, {
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.APP_URL?.startsWith("https") ?? false,
      path: "/",
      maxAge: 7 * 24 * 3600,
    });
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|sw.js|manifest.webmanifest).*)"],
};
