# Deploying TradeMind AI

Two paths: **A) demo deployment** (Supabase free tier for Auth/database; no broker or SMTP
credentials required) and **B) the demo→real upgrade path** (Upstox data + live-trading gates).

> Note: Vercel Hobby is **non-commercial** per its licence — listed here as an external gate.

---

## Path A — Free demo deployment (no broker or SMTP credentials)

### 1. Supabase (free tier) — Auth and database

1. Create a project at supabase.com (free tier).
2. Settings → Database → Connection string → **URI** (use the pooled `:6543` connection for
   serverless). It looks like:
   `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`
   The app automatically adds `pgbouncer=true&connection_limit=1` for Supabase pooler URLs
   on port 6543 (required for Prisma through the transaction pooler).
3. In `prisma/schema.prisma` switch the datasource provider:
   ```prisma
   datasource db {
     provider = "postgresql"          // was: "sqlite"
     url      = env("DATABASE_URL")
   }
   ```
4. Run the migration against Supabase from your machine:
   ```bash
   DATABASE_URL="postgresql://…:6543/postgres" npx prisma db push
   DATABASE_URL="postgresql://…:6543/postgres" npx tsx prisma/seed.ts
   ```
   (Seeding is optional on the server; the app also runs against an empty universe with an
   explicit "no instruments seeded" empty state. Seed for full functionality.)

### 2. Row Level Security (recommended for hosted Supabase)

The app enforces ownership server-side on every query. For defence in depth, also enable RLS in
the Supabase SQL editor. Example policy set (repeat per user table):

```sql
alter table "Watchlist" enable row level security;
create policy "own rows" on "Watchlist"
  for all using ("userId" = current_setting('app.user_id', true)::text);
```

Because Next.js connects with a single pooled DB user, the application sets no per-request
`app.user_id`; treat RLS as a second layer once you switch to Supabase Auth's JWT claims
(see Path B step 5). This is an **external gate**: deploy without RLS only if you accept
application-level enforcement alone, or wire Supabase Auth per the checklist.

### 3. Vercel (Hobby)

1. Push the repo to GitHub → "Import project" in Vercel.
2. Environment variables (Project → Settings → Environment Variables):

   | Key | Value |
   | --- | --- |
   | `DATABASE_URL` | the Supabase pooled URI from step A.1 |
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` (Project Settings → API) |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the project's publishable / anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | the project's secret / service-role key (server only) |
   | `SESSION_SECRET` | `openssl rand -base64 48` output |
   | `TOKEN_ENCRYPTION_KEY` | `openssl rand -hex 32` output |
   | `APP_URL` | `https://<your-app>.vercel.app` |
   | `LIVE_TRADING_ENABLED` | `false` (leave unset = false) |
   | `DEMO_MODE` | `true` |
   | `DATA_SOURCE` | `demo` |
   | `CRON_SECRET` | `openssl rand -hex 24` (protects /api/cron/*) |

3. Build settings: defaults (build = `prisma generate && next build`). No changes needed.
4. Deploy. Visit `https://<app>.vercel.app/api/health` → `{"status":"healthy"}`.
5. Cron: `vercel.json` schedules `GET /api/cron/tick` daily at 04:00 UTC; Vercel Hobby
   sends `Authorization: Bearer $CRON_SECRET`. See the cron cadence note below.

### 4. Verify the deployment

```bash
curl https://<app>/api/health
# signup via the UI, verify through Supabase Auth, run a backtest, place a paper order
```

---

## Path B — Upgrading to real integrations

Each step is independent; do them in order.

### 1. Real email (SMTP)

1. Get any SMTP account (Resend, SES, Postmark free tiers all work).
2. `.env`:
   ```
   SMTP_URL=smtp://USER:PASS@smtp.example.com:587
   MAIL_FROM="TradeMind AI <no-reply@yourdomain>"
   ```
3. Restart. Verification/reset emails now send; the demo-inbox path disables automatically
   (`DEMO_MODE=false` or simply having SMTP_URL present keeps links out of HTTP responses).

### 2. Upstox market data (official free API)

1. Sign up at Upstox → Developer console → create an app (API key + secret).
2. Redirect URI: `https://<app>/api/broker/upstox/callback` (add `http://localhost:3000/api/broker/upstox/callback` for dev).
3. `.env`:
   ```
   UPSTOX_CLIENT_ID=...
   UPSTOX_CLIENT_SECRET=...
   UPSTOX_REDIRECT_URI=...
   DATA_SOURCE=upstox
   ```
4. Import the Upstox instrument master (CSV from Upstox docs) so symbols map to
   `NSE_EQ|ISIN` instrument tokens — populate the mapping consumed by
   `setUpstoxInstrumentTokenResolver` (documented in `src/lib/market/upstox.ts`).
5. Broker page → "Connect Upstox" → official OAuth login → token stored AES-256-GCM encrypted.
6. Tokens expire daily (~3:30 AM IST): reconnect from the broker page when prompted.

### 3. Live trading (requires every gate + external approvals)

Checklist (all must be true; enforced where technically possible, audited always):

1. `LIVE_TRADING_ENABLED=true` in the server env (platform master switch).
2. `DEMO_MODE=false`.
3. Re-verify the v2 endpoints marked in `src/lib/market/upstox.ts` against current Upstox docs.
4. Broker app approval + API subscription active on your Upstox account.
5. **SEBI / regulatory review for algo trading** — external gate; consult the current SEBI
   framework for retail algo rules and your broker's requirements. The app claims nothing here.
6. Per-user: risk acknowledgement (already required), kill switch off, limits configured.
7. Per-order: explicit confirmation in the ticket; live orders are LIMIT-only by schema.

### 4. Supabase Auth (wired)

Sign-up, sign-in, logout, password change and password reset now run through Supabase Auth
(`@supabase/ssr`). Accounts appear in Supabase → **Authentication → Users** and are mirrored
into the local `User` table with the same id, so all app data still works.

1. Required env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY` (the service-role key is used to migrate legacy accounts
   and to delete users).
2. Supabase → Authentication → **URL Configuration**: set Site URL to your app URL and add
   `<APP_URL>/auth/callback` (plus `http://localhost:3000/auth/callback` for local dev) to
   the Redirect URLs.
3. Accounts created before this upgrade migrate automatically: on their next sign-in with
   the old password (or via password reset), the old row and all its data are moved to the
   new Supabase Auth user id.
4. Email confirmation: this project sets `mailer_autoconfirm=true` so demo sign-up works
   without an email server. For production, configure custom SMTP in Supabase, set
   `mailer_autoconfirm=false`, and password-reset / verification emails will be delivered.
5. Key code: `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`,
   `src/lib/auth/session.ts`, `src/middleware.ts`, `src/app/auth/callback/route.ts`.
6. RLS is still optional; wire it with `auth.uid()` claims (see A.2) if you enable it.

### 5. Upstash Redis (optional, multi-instance rate limiting)

```
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```
Then swap the in-memory store in `src/lib/rate-limit.ts` for `@upstash/ratelimit` (single file).

---

## Docker (local parity)

```bash
docker compose up --build     # builds the app, SQLite profile, port 3000
# Set a strong, local-only POSTGRES_PASSWORD in your shell or .env first.
# The optional Postgres profile binds only to localhost:
docker compose --profile postgres up
```

## GitHub Actions cron (alternative to Vercel Cron)

`.github/workflows/cron.yml` is manual-only by default because this project uses Vercel Cron.
To schedule it, add a GitHub Actions `schedule` trigger and set `APP_URL` and `CRON_SECRET` as
repository secrets. Disable Vercel Cron first to avoid double-ticking.

## Strategy builder, auto paper, sharing and alert channels

- **Strategy Builder** (`/lab/builder`): no-code rules (SMA, EMA, RSI, MACD, Bollinger,
  ATR, 52-week high/low, rolling VWAP, fixed value) with stop-loss, target, trailing stop
  and max holding exits. Saved rows live in `SavedStrategy` (`rulesJson` for custom rules).
- **Auto paper trading**: turn on *Auto paper* on a saved strategy. It runs inside
  `/api/cron/tick`, evaluates the last **completed** daily candle and places PAPER market
  orders only, inside the user's risk limits. One order per bar per side (idempotent).
- **Cron cadence**: Vercel Hobby allows one cron run per day; `vercel.json` runs at 04:00 UTC
  (09:30 IST). Price/RSI/200-day-average/52-week alerts and auto paper are therefore checked
  once a day. For 5-minute checks, use an external scheduler that calls `/api/cron/tick`
  with `Authorization: Bearer <CRON_SECRET>` (and remove the Vercel cron to avoid double ticks).
- **TradingView webhook**: Settings → TradingView webhook → Generate token. Use the displayed
  endpoint as the alert webhook URL and include the generated token in the JSON message body,
  for example `{"token":"<generated-token>","symbol":"RELIANCE","side":"BUY","quantity":5,"id":"{{timenum}}"}`.
  The token is shown only once and stored as a hash. Always PAPER orders.
- **Alert channels** (optional, free tiers available):
  - Email: set `SMTP_URL` (and `MAIL_FROM`). Users can turn email alerts on/off in Settings.
  - Telegram: set `TELEGRAM_BOT_TOKEN` (from @BotFather). Users enter their chat ID in Settings.
- **Public sharing**: *Share* on a backtest publishes it at `/strategies/<slug>`; the
  `/strategies` page lists all shared runs and lets signed-in users copy one into their lab.
- **Database**: the migration adds `User.telegramChatId`, `User.emailAlertsEnabled`,
  `User.webhookToken`, `BacktestRun.isPublic`, `BacktestRun.publicSlug`,
  `BacktestRun.description`, `SavedStrategy.{symbol,rulesJson,autoPaper,lastAutoBar,lastAutoAt}`
  and the extra `AlertKind` values. Run `npx prisma db push` against any new database.
