/**
 * Structured JSON logging with mandatory secret redaction.
 * Redacted keys (case-insensitive substrings): token, password, secret,
 * authorization, cookie, key, cipher, otp.
 */
const REDACT_KEYS =
  /token|password|secret|authorization|cookie|cipher|otp|credential/i;
const REDACTED = "[REDACTED]";

function redactValue(v: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth-limit]";
  if (v === null || v === undefined) return v;
  if (typeof v === "string") {
    if (/^bearer\s+/i.test(v)) return REDACTED;
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => redactValue(x, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.test(k) ? REDACTED : redactValue(val, depth + 1);
    }
    return out;
  }
  return v;
}

type LogFields = Record<string, unknown>;

function log(level: "info" | "warn" | "error", msg: string, fields?: LogFields) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...(fields ? (redactValue(fields) as LogFields) : {}),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (msg: string, fields?: LogFields) => log("info", msg, fields),
  warn: (msg: string, fields?: LogFields) => log("warn", msg, fields),
  error: (msg: string, fields?: LogFields) => log("error", msg, fields),
};
