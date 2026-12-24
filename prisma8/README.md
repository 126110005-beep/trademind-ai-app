# Prisma 8 contract (not yet wired)

`contract.prisma` is the TradeMind schema converted for Prisma 8 (PSL authoring, PostgreSQL target).

Status: **phase 1 of the Prisma 8 migration**. The app still runs on Prisma 6 (`prisma/schema.prisma`).
Nothing in the build reads this directory yet.

Conversions from `prisma/schema.prisma`:
- `@updatedAt` → `@onCreate(now()) @onUpdate(now())`
- `@default(cuid())` → `@onCreate(cuid(2))` (Prisma 8 requires an explicit version)
- `// use prisma-8` header and `capabilities { +postgresDriver }` added by `prisma orm init`. The `+postgres18` capability was removed because production Supabase runs Postgres 17.

Verified on PostgreSQL 17.6 (matches production Supabase `trademind-ai-db`, ap-south-1): `prisma contract emit` succeeds, and `prisma db init` creates all tables and signs the database on a fresh database.
Still open: the Prisma 8 runtime, the query layer rewrite, and the production database move (index names differ; needs backup and approval).
