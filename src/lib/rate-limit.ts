import type { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/log";
import { istDateString } from "@/lib/ist";

/**
 * Two layers:
 *
 *  - `rateLimit` is an in-process sliding window. It is free, but every
 *    serverless instance has its own copy, so on its own it does not limit a
 *    client whose requests land on different instances.
 *  - `sharedRateLimit` adds a fixed-window counter in the database, which all
 *    instances share. If the database call fails, the in-process result stands.
 */
interface Bucket {
  hits: number[]; // timestamps (ms)
}
const buckets = new Map<string, Bucket>();
let lastSweep = 0;

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [k, b] of buckets) {
    if (b.hits.length === 0 || now - b.hits[b.hits.length - 1] > 3_600_000)
      buckets.delete(k);
  }
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function rateLimit(
  key: string,
  limit: number,
  windowSec: number
): RateLimitResult {
  const now = Date.now();
  sweep(now);
  const b = buckets.get(key) ?? { hits: [] };
  const windowStart = now - windowSec * 1000;
  b.hits = b.hits.filter((t) => t > windowStart);
  if (b.hits.length >= limit) {
    const oldest = b.hits[0];
    buckets.set(key, b);
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.ceil((oldest + windowSec * 1000 - now) / 1000),
    };
  }
  b.hits.push(now);
  buckets.set(key, b);
  return { ok: true, remaining: limit - b.hits.length, retryAfterSec: 0 };
}

const SHARED_PREFIX = "RL:";

/** Rate limit shared by every server instance. `key` may hold an IP address, so
 *  only its hash is stored. */
export async function sharedRateLimit(
  key: string,
  limit: number,
  windowSec: number
): Promise<RateLimitResult> {
  const local = rateLimit(key, limit, windowSec);
  if (!local.ok) return local;

  const now = Date.now();
  const windowMs = windowSec * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const dbKey = `${SHARED_PREFIX}${createHash("sha256").update(key).digest("hex").slice(0, 32)}:${windowSec}:${windowStart}`;
  try {
    const row = await prisma.dailyRateLimit.upsert({
      where: { key: dbKey },
      create: { key: dbKey, count: 1 },
      update: { count: { increment: 1 } },
    });
    if (row.count > limit) {
      return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)) };
    }
    return { ok: true, remaining: Math.min(local.remaining, limit - row.count), retryAfterSec: 0 };
  } catch (e) {
    logger.error("shared_rate_limit_failed", { err: String(e) });
    return local;
  }
}

/** Deletes counters that no window or trading day can still use. */
export async function pruneRateLimitCounters(now = new Date()): Promise<number> {
  const { count } = await prisma.dailyRateLimit.deleteMany({
    where: { updatedAt: { lt: new Date(now.getTime() - 3 * 24 * 3600_000) } },
  });
  return count;
}

/**
 * Persistent daily counter used for the per-user max-orders-per-day limit.
 * Takes the caller's transaction so the count commits with the order itself.
 */
export async function incrementDailyCounter(
  userId: string,
  kind: string,
  db: Prisma.TransactionClient = prisma
): Promise<number> {
  const day = istDateString(); // per-IST-day buckets, matching the trading calendar
  const key = `${kind}:${userId}:${day}`;
  const row = await db.dailyRateLimit.upsert({
    where: { key },
    create: { key, count: 1 },
    update: { count: { increment: 1 } },
  });
  return row.count;
}

export async function readDailyCounter(
  userId: string,
  kind: string,
  db: Prisma.TransactionClient = prisma
): Promise<number> {
  const day = istDateString(); // per-IST-day buckets, matching the trading calendar
  const row = await db.dailyRateLimit.findUnique({
    where: { key: `${kind}:${userId}:${day}` },
  });
  return row?.count ?? 0;
}
