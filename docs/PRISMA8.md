# Prisma 8 migration notes

The app moved from Prisma 6 (`@prisma/client`, `prisma/schema.prisma`) to Prisma 8
(`@prisma/orm-postgres`, the PSL contract in `src/prisma/contract.prisma`).

## What changed

- **Schema**: `src/prisma/contract.prisma` is the source of truth. `npm run contract:check`
  re-emits `contract.json` and `contract.d.ts` and fails if they differ from what is committed.
- **Client**: `src/prisma/db.ts` builds the client. `src/lib/prisma.ts` exports `db`
  (transactions), `orm` (model queries), `isUniqueViolation`, `notFound`, and `pingDatabase`.
- **Query style**: `orm.Model.where({...}).first() / .all() / .updateAll() / .deleteAll()`,
  `db.transaction(async (tx) => ...)`. Bulk writes need a condition (Prisma 8 refuses an empty filter).
- **Schema setup**: `npx prisma db init --yes` replaces `prisma db push`. It is additive and signs
  the database with the contract hash. There is no `prisma generate` step.
- **Build**: `npm run build` is just `next build`. CI runs `contract:check` before the build, and
  the `database` job runs `db init` against a fresh Postgres 17 and then `npm run test:db`.

## Verified locally

- `tsc --noEmit`: clean.
- `npm test`: 85 unit tests pass.
- `npm run test:db` against a fresh Postgres 17 database (`db init` first): 43 DB tests pass,
  including races, account recovery, rate limits, the cron tick, and auto-paper idempotency.

## Open items (not yet verified)

1. **Supabase transaction pooler (port 6543).** Prisma 6 needed `pgbouncer=true` there. Prisma 8
   has no equivalent URL flag. The code currently only caps the pool at one connection for pooler
   URLs. A probe did not show named prepared statements being sent, so the cause is not confirmed,
   but the pooler path has NOT been tested against a real transaction pooler. Test it before
   relying on it in production.
2. **Production database.** The live Supabase database still has the Prisma 6 schema and index
   names. Prisma 8 names indexes with a hash suffix, so `db verify` against production would
   report differences. Moving production needs a backup and an explicit go-ahead. This change does
   not touch production.
3. **Next.js 16 `middleware.ts`** should be renamed to `proxy.ts`. Not done in this change.

## Rollback

The Prisma 6 schema is in git history at commit `5f4160c` (`prisma/schema.prisma`) and the
pre-migration `src/lib/prisma.ts` is at the same commit.
