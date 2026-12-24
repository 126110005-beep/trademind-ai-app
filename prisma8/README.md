# Prisma 8 contract (not yet wired)

`contract.prisma` is the TradeMind schema converted for Prisma 8 (PSL authoring, PostgreSQL target).

Status: **phase 1 of the Prisma 8 migration**. The app still runs on Prisma 6 (`prisma/schema.prisma`).
Nothing in the build reads this directory yet.

Conversions from `prisma/schema.prisma`:
- `@updatedAt` → `@onCreate(now()) @onUpdate(now())`
- `@default(cuid())` → `@onCreate(cuid(2))` (Prisma 8 requires an explicit version)
- `// use prisma-8` header and `capabilities { +postgres18 +postgresDriver }` added by `prisma orm init`

Verified: `prisma contract emit` succeeds, and `prisma db init` creates all tables on a fresh PostgreSQL database.
Still open: `capabilities` requires PostgreSQL 18 features; check the production Supabase version before wiring.
