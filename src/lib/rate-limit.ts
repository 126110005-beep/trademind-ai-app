import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/log";
import { istDateString } from "@/lib/ist";

/**
 * In-process sliding-window rate limiter.
 * Suitable for single-instance (Vercel Hobby / local). For multi-instance
 * deployments set UPSTASH_REDIS_REST_URL/TOKEN — see DEPLOY.md; the call
 * signature stays the same.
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

/** Persistent daily counter used for the per-user max-orders-per-day limit. */
export async function incrementDailyCounter(
  userId: string,
  kind: string
): Promise<number> {
  const day = istDateString(); // per-IST-day buckets, matching the trading calendar
  const key = `${kind}:${userId}:${day}`;
  try {
    const row = await prisma.dailyRateLimit.upsert({
      where: { key },
      create: { key, count: 1 },
      update: { count: { increment: 1 } },
    });
    return row.count;
  } catch (e) {
    logger.error("daily_counter_failed", { kind, userId, err: String(e) });
    return 0;
  }
}

export async function readDailyCounter(
  userId: string,
  kind: string
): Promise<number> {
  const day = istDateString(); // per-IST-day buckets, matching the trading calendar
  const row = await prisma.dailyRateLimit.findUnique({
    where: { key: `${kind}:${userId}:${day}` },
  });
  return row?.count ?? 0;
}
