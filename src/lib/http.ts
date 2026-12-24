import { NextRequest, NextResponse } from "next/server";
import { ZodError, ZodType } from "zod";
import { CSRF_COOKIE, getSessionUser, type SessionUser } from "@/lib/auth/session";
import { sharedRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/log";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>
  ) {
    super(message);
  }
}

export function jsonOk(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data as object, {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>
) {
  return NextResponse.json(
    { error: { code, message, ...(extra ?? {}) } },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "local";
}

/**
 * CSRF protection: double-submit cookie + same-origin check on every
 * state-changing request.
 */
export function assertCsrf(req: NextRequest): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const cookieToken = req.cookies.get(CSRF_COOKIE)?.value;
  const headerToken = req.headers.get("x-csrf-token");
  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    throw new ApiError(403, "CSRF_FAILED", "Missing or invalid CSRF token");
  }
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const o = new URL(origin);
      const host = req.headers.get("host") ?? new URL(req.url).host;
      if (o.host !== host) {
        throw new ApiError(403, "ORIGIN_MISMATCH", "Cross-origin request blocked");
      }
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(403, "BAD_ORIGIN", "Invalid origin");
    }
  }
}

/** Guard: requires a logged-in (and optionally verified) user. */
export async function requireUser(
  opts: { requireVerified?: boolean } = {}
): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  if (opts.requireVerified !== false && !user.emailVerified) {
    throw new ApiError(403, "EMAIL_UNVERIFIED", "Please verify your email first");
  }
  return user;
}

/** Per-client limit shared by all server instances. Always await it. */
export async function enforceRateLimit(
  req: NextRequest,
  bucket: string,
  limit: number,
  windowSec: number
): Promise<void> {
  const res = await sharedRateLimit(`${bucket}:${clientIp(req)}`, limit, windowSec);
  if (!res.ok) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again shortly.", {
      retryAfterSec: res.retryAfterSec,
    });
  }
}

type Handler = (req: NextRequest, ctx: RouteCtx) => Promise<Response>;
interface RouteCtx {
  params: Promise<Record<string, string>>;
}

/** Wraps a route handler with uniform error handling + logging. */
export function handler(fn: Handler): Handler {
  return async (req: NextRequest, ctx: RouteCtx) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status >= 500) logger.error("api_error", { code: e.code, err: e.message });
        return jsonError(e.status, e.code, e.message, e.extra);
      }
      // Domain errors (order pipeline etc.) carry status/code; map them so
      // clients see the truthful reason instead of a bare 500.
      const domain = e as { status?: unknown; code?: unknown; extra?: unknown; message?: unknown };
      if (
        typeof domain.status === "number" &&
        typeof domain.code === "string" &&
        typeof domain.message === "string" &&
        Number.isInteger(domain.status) &&
        domain.status >= 400 &&
        domain.status < 600
      ) {
        if (domain.status >= 500) logger.error("api_error", { code: domain.code, err: domain.message });
        return jsonError(
          domain.status,
          domain.code,
          domain.message,
          domain.extra && typeof domain.extra === "object" ? (domain.extra as Record<string, unknown>) : undefined
        );
      }
      if (e instanceof ZodError) {
        return jsonError(400, "VALIDATION", "Invalid request", {
          issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }
      logger.error("api_unhandled", { err: String(e), url: req.url });
      return jsonError(500, "INTERNAL", "Something went wrong. Please try again.");
    }
  };
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "BAD_JSON", "Request body must be valid JSON");
  }
  return schema.parse(raw);
}
