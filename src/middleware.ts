import { NextRequest, NextResponse } from "next/server";

/**
 * Issues a CSRF cookie to any visitor who lacks one (anonymous signup/login
 * need it before they ever have a session). The double-submit check in
 * assertCsrf() then validates the echoed header on mutating requests.
 */
export function middleware(req: NextRequest) {
  const res = NextResponse.next();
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
