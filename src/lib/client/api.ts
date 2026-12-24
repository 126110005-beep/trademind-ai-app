/** CSRF-aware fetch wrapper for all mutating calls. Reads tm_csrf cookie. */
function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)tm_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  issues?: { path: string; message: string }[];
  checks?: { name: string; ok: boolean; detail: string }[];
  retryAfterSec?: number;
}

export class ApiClientError extends Error {
  constructor(public status: number, public payload: ApiErrorPayload) {
    super(payload.message);
  }
}

export async function api<T>(
  path: string,
  opts: { method?: string; body?: unknown; signal?: AbortSignal; headers?: Record<string, string> } = {}
): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers ?? {}) };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const csrf = csrfToken();
    if (csrf) headers["x-csrf-token"] = csrf;
  }
  const res = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    signal: opts.signal,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const payload =
      data && typeof data === "object" && "error" in data
        ? (data as { error: ApiErrorPayload }).error
        : { code: "UNKNOWN", message: `Request failed (${res.status})` };
    throw new ApiClientError(res.status, payload);
  }
  return data as T;
}

/** Generates an idempotency key for order submissions. */
export function newIdempotencyKey(): string {
  // randomUUID exists only on https and localhost.
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 12);
  return `o-${Date.now().toString(36)}-${random}`;
}
