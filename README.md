# TradeMind AI

A stock-market **research, backtesting and paper-trading** web app for Indian equities (NSE/BSE).
Premium fintech UI, transparent strategies with Indian transaction-cost modelling, a full order
pipeline on **simulated data**, and an append-only audit trail.

> **Safety by default**: live broker trading is **OFF** (env flag + per-user opt-in + per-order
> confirmation). The app runs **fully functional with zero credentials** in demo/paper mode.

---

## Quick start (one documented path, zero credentials)

```bash
npm install
npm run setup        # prisma db push + seed 61 instruments × ~1050 simulated daily candles
npm run dev          # → http://localhost:3000
```

That's it. No API keys, no Supabase, no broker account required. Signup, email verification
(in-app demo inbox — no SMTP needed), watchlists, charts, backtests, paper orders, alerts and the
audit log all work offline against the seeded `DEMO_SIMULATED` dataset.

Run the test suites:

```bash
npm run test         # 19 unit/integration tests (engine, indicators, charges, state machine)
npm run lint && npm run type-check
npm run build        # production build
npm run test:e2e     # 40-check end-to-end journey against a running dev server
```

## What's inside

| Area | Detail |
| --- | --- |
| **Frontend** | Next.js 15 App Router + TypeScript + Tailwind + shadcn-style components, Framer Motion (subtle), TradingView Lightweight Charts v5, Recharts. Dark/light themes, command palette (Ctrl/Cmd+K), keyboard shortcuts (g-d/g-m/g-l/...), mobile bottom nav, PWA installable. |
| **Backend** | Next.js route handlers, Zod validation everywhere, CSRF double-submit + same-origin checks, in-process rate limiting, structured logs with secret redaction, security headers. |
| **Data** | Prisma + SQLite locally. Ownership checked server-side on **every** query. Postgres (Supabase) ready — same schema, see DEPLOY.md. |
| **Auth** | Email + bcrypt password (own implementation in demo mode), DB-backed revocable sessions (HttpOnly cookies), hashed verification/reset tokens, demo inbox for zero-credential flows, password rotation invalidates sessions. |
| **Market data** | `BrokerAdapter` interface. `MockBroker` (paper, deterministic simulated feed, labelled `DEMO_SIMULATED`) + `UpstoxAdapter` (official v2 OAuth + REST, verified against current docs). |
| **Backtest engine** | Pure TypeScript module (`src/lib/engine`) with **no access to order execution**. No look-ahead (signals on bar i, execution at bar i+1 open), Indian charges (brokerage, STT, exchange, SEBI, GST, stamp duty), slippage, train/test split, walk-forward, parameter-sensitivity heatmap, overfitting warnings. |
| **Orders** | Durable state machine + idempotency keys, risk gates (kill switch, max order value, max exposure, daily loss, order-rate), truthful broker-failure handling with reconciliation before any retry. |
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
    (app)/                 dashboard, markets, lab, backtests, portfolio, trade,
                           broker, audit, alerts, settings, onboarding
    api/                   REST API (auth, market data, watchlists, backtests,
                           orders, portfolio, risk, broker, alerts, audit, cron)
    legal/ support/ status/ demo-inbox
  components/              UI primitives, shell, charts
  lib/
    engine/                backtest engine (pure, isolated from execution)
    market/                BrokerAdapter: mock-broker, upstox, demo-data, data
    orders/                state machine, risk checks, order service
    auth/                  session + password
    client/                CSRF-aware fetch helper
  middleware.ts            anonymous CSRF cookie issuance
prisma/                    schema + deterministic seed
tests/                     vitest unit/integration tests
scripts/e2e-journey.ts     40-check HTTP journey test
docs/                      ASSUMPTIONS.md, DEPLOY.md, API.md
docker-compose.yml         local Postgres profile (optional)
.github/workflows/cron.yml scheduled tick (optional CI cron)
```

## Environment

Copy `.env.example` → `.env`. Everything is optional except the three core vars
(`DATABASE_URL`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`). See DEPLOY.md for the full
demo→real upgrade path (Supabase, Upstox, SMTP, live trading gates).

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
| `npm run test` | Vitest unit + integration |
| `npm run test:e2e` | 40-check journey vs running server |
| `npm run db:seed` | Re-seed simulated data (idempotent) |
