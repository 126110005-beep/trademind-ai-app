import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/log";
import { REDACT_KEYS_PLACEHOLDER } from "./redact-guards";

export type AuditCategory =
  | "AUTH"
  | "WATCHLIST"
  | "STRATEGY"
  | "BACKTEST"
  | "ORDER"
  | "RISK"
  | "BROKER"
  | "ACCOUNT"
  | "ALERT";

/**
 * Append-only audit writer. No update/delete paths exist anywhere in the app
 * for AuditLog rows. `detail` must never contain secrets — callers pass only
 * identifiers, counts and enum-like values; this function redacts defensively.
 */
export async function audit(input: {
  userId?: string | null;
  category: AuditCategory;
  action: string;
  target?: string;
  detail?: Record<string, unknown>;
  ip?: string;
}): Promise<void> {
  try {
    const safeDetail: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input.detail ?? {})) {
      if (REDACT_KEYS_PLACEHOLDER.test(k)) continue;
      safeDetail[k] = typeof v === "object" && v !== null ? JSON.stringify(v).slice(0, 500) : v;
    }
    await prisma.auditLog.create({
      data: {
        userId: input.userId ?? null,
        category: input.category,
        action: input.action,
        target: (input.target ?? "").slice(0, 120),
        detailJson: JSON.stringify(safeDetail),
        ip: (input.ip ?? "").slice(0, 64),
      },
    });
  } catch (e) {
    // Audit failures must never break the main flow, but must be visible.
    logger.error("audit_write_failed", {
      action: input.action,
      err: String(e),
    });
  }
}
