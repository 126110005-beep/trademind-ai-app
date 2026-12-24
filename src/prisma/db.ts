import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract.d.js';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

/**
 * Supabase's transaction pooler (port 6543) is the URL the hosted app uses, and
 * Prisma 6 needed `pgbouncer=true` and `connection_limit=1` for it. Prisma 8 has
 * no URL flags for this, so the pool size is set here. Whether Prisma 8 still
 * needs its prepared statements disabled behind the pooler is NOT yet verified
 * against a transaction pooler; see docs/PRISMA8.md.
 */
export function isSupabaseTransactionPooler(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') return false;
    return parsed.hostname.endsWith('.pooler.supabase.com') && parsed.port === '6543';
  } catch {
    return false;
  }
}

const url = process.env['DATABASE_URL']!;

export const db = postgres({
  contract,
  url,
  ...(isSupabaseTransactionPooler(url) ? { poolOptions: { max: 1 } } : {}),
});
