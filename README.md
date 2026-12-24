# TradeMind AI

A stock-market **research, backtesting and paper-trading** web app for Indian equities (NSE/BSE).
Premium fintech UI, transparent strategies with Indian transaction-cost modelling, a full order
pipeline, and an append-only audit trail. Market data is Yahoo Finance by default or seeded
simulated data when `DATA_SOURCE=demo`.

> **Safety by default**: live broker trading is **OFF** (env flag + per-user opt-in + per-order
> confirmation). Demo/paper mode needs no broker or SMTP credentials, but authentication requires
> a Supabase Auth project and its public URL/key.

---

## Quick start (local SQLite + Supabase Auth)

```bash
npm install
npm run setup        # create the local schema and seed demo instruments/candles
npm run dev          # → http://localhost:3000
```

Before running setup, copy `.env.example` to `.env` and set `DATABASE_URL`, `SESSION_SECRET`,
`TOKEN_ENCRYPTION_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
Configure Supabase Auth email confirmation (or SMTP) for signup and password recovery. A broker
account, broker API keys, and SMTP are not required for paper trading. The default
`DATA_SOURCE=yahoo` uses Yahoo Finance; set `DATA_SOURCE=demo` to use the seeded, simulated data.

Run the test suites:

```bash
npm run test         # unit tests, no database needed
npm run lint && npm run type-check
npm run build        # production build
npm run test:e2e     # 38-check end-to-end journey against a running dev server
```

### Tests that need a database

`npm run test:db` covers what mocks cannot show: order races, account recovery, rate limits and
the cron tick. It writes rows, so it only accepts a database on your own machine. CI runs it too.

```bash
docker run --rm -d -p 5433:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine
export DATABASE_URL=postgresql://postgres@127.0.0.1:5433/postgres
node scripts/prepare-db.mjs && npx prisma db push && npm run test:db

unset DATABASE_URL    # back to SQLite; also undoes the edit to prisma/schema.prisma
node scripts/prepare-db.mjs && npx prisma generate
```

## What's inside

| Area | Detail |
| --- | --- |
| **Frontend** | Next.js 15 App Router + TypeScript + Tailwind + shadcn-style components, Framer Motion (subtle), TradingView Lightweight Charts v5, Recharts. Dark/light themes, command palette (Ctrl/Cmd+K), keyboard shortcuts (g-d/g-m/g-l/...), mobile bottom nav, PWA installable. |
| **Backend** | Next.js route handlers, Zod validation everywhere, CSRF double-submit + same-origin checks, rate limits shared across instances, structured logs with secret redaction, security headers. |
| **Data** | Prisma + SQLite locally. Ownership checked server-side on **every** query. Postgres (Supabase) ready — same schema, see DEPLOY.md. |
| **Auth** | Supabase Auth for signup, sign-in, email confirmation, and password recovery; users are mirrored into the local database. Bcrypt is retained for legacy-account migration. |
| **Market data** | Yahoo Finance is the default (`YAHOO_LIVE`); `DATA_SOURCE=demo` uses seeded `DEMO_SIMULATED` data. The technical screener and cross-symbol robustness report accept user-supplied CSV and process it in-browser without uploading it. `BrokerAdapter` supports paper execution and the Upstox OAuth/REST integration (live orders have not yet been tried on a real account). |
| **Backtest engine** | Pure TypeScript module (`src/lib/engine`) with **no access to order execution**. No look-ahead (signals on bar i, execution at bar i+1 open), Indian charges (brokerage, STT, exchange, SEBI, GST, stamp duty), slippage, train/test split, walk-forward, parameter-sensitivity heatmap, overfitting warnings, and a daily equity-curve replay with recorded entry/exit rationale. |
| **Orders** | Durable state machine + idempotency keys, risk gates (kill switch, max order value, max exposure, daily loss, order-rate), truthful broker-failure handling with reconciliation before any retry. The paper position-size calculator uses user-entered values; a paper-fill journal stores notes in per-user browser storage only. Both are research tools, not advice. |
| **Audit** | Append-only `AuditLog` (no update/delete code paths). Consent, orders, broker responses, risk triggers, cancellations — never secrets. |

## The five strategies (all explained in plain English in-app)

1. **SMA Crossover** — trend following via fast/slow moving-average crosses
2. **RSI Mean Reversion** — buy oversold bounces, exit on recovery
3. **Donchian Breakout** — buy N-day-high breakouts, exit on M-day-low breaks
4. **Momentum Rotation (vs NIFTY 50)** — hold only while the stock outpaces the index
5. **Bollinger Reversion** — buy statistical dips below the lower band, exit at the mean

## Repository map

```
src/
  app/                     pages + API route handlers
    (auth)/                login / signup / verify / reset
    (app)/                 dashboard, markets, lab, backtests, portfolio, risk-calculator,
                           screener, journal, trade,
                           broker, audit, alerts, settings, onboarding
    api/                   REST API (auth, market data, watchlists, backtests,
                           orders, portfolio, risk, broker, alerts, audit, cron)
    legal/ support/ status/ demo-inbox
  components/              UI primitives, shell, charts
  lib/
    engine/                backtest engine (pure, isolated from execution)
    market/                broker adapters, demo/Yahoo data services, market-status clock
    orders/                state machine, risk checks, order service
    auth/                  session + password
    client/                CSRF-aware fetch helper
  proxy.ts                 session refresh and anonymous CSRF cookie
prisma/                    schema + deterministic seed
tests/                     vitest unit/integration tests
scripts/e2e-journey.ts     38-check HTTP journey test
docs/                      ASSUMPTIONS.md, DEPLOY.md, API.md
docker-compose.yml         local Postgres profile (optional)
.github/workflows/ci.yml   lint, types, tests, build, database tests
.github/workflows/cron.yml manual cron tick
```

## Environment

Copy `.env.example` → `.env`. Required values are `DATABASE_URL`, `SESSION_SECRET`,
`TOKEN_ENCRYPTION_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
The Supabase service-role key, Upstox credentials, SMTP, and live-trading flag are optional.
See DEPLOY.md for the full demo→real upgrade path and live-trading gates.

## Legal & safety summary

- Research tool only — **not** a SEBI-registered adviser; no personalised advice, no
  guaranteed-return claims, no strategy ranking by return alone.
- All data labelled (`DEMO_SIMULATED` / broker source) with timestamps. Demo data never
  resembles broker activity and orders are never shown successful before broker confirmation.
- Risk disclosure prominent: landing footer, signup gate, onboarding acknowledgement (versioned),
  per-strategy risk panels, backtest warning banners as prominent as P&L.
- SEBI/broker compliance is treated as an **external gate** — listed as checklist items, never
  claimed as satisfied.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm run setup` | Create schema + seed demo data |
| `npm run build` / `start` | Production build / serve |
| `npm run lint` / `type-check` | ESLint / tsc |
| `npm run test` | Vitest unit tests |
| `npm run test:db` | Database tests (local Postgres) |
| `npm run test:e2e` | 38-check journey vs running server |
| `npm run db:seed` | Re-seed simulated data (idempotent) |
