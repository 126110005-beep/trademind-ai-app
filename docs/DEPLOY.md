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
   For pooler URLs on port 6543 the app caps its connection pool at one connection. Prisma 8
   has no `pgbouncer` URL flag; see docs/PRISMA8.md for the open pooler question.
3. Create the schema on Supabase from your machine. Prisma 8 reads the checked-in contract
   (`src/prisma/contract.prisma`), so there is no generate or provider-switch step. `db init` only
   adds what is missing, and it signs the database with the contract hash:
   ```bash
   DATABASE_URL="postgresql://…:5432/postgres" npx prisma db init --yes
   DATABASE_URL="postgresql://…:5432/postgres" npx tsx prisma/seed.ts
   ```
   Use the direct connection (port 5432) for schema work. Do not run `db init` against a
   database that already has the Prisma 6 schema without a backup; see docs/PRISMA8.md.
   (Seeding is optional on the server; the app also runs against an empty universe with an
   explicit "no instruments seeded" empty state. Seed for full functionality.)

### 2. Row Level Security (required on Supabase)

Supabase publishes every table in the `public` schema through its REST API, and grants the
`anon` role access to tables that `prisma db push` creates. The anon key is in the browser
bundle, so **without this step anyone can read and change every row, including `User` and
`Order`**. Run it once after every `prisma db push` that adds a table:

```bash
npx prisma db execute --file scripts/enable-rls.sql --url "postgresql://…:6543/postgres"
```

or paste `scripts/enable-rls.sql` into the Supabase SQL editor. The script lists tables by
name, so add new tables to it. The app connects as the table owner, which RLS does not
restrict, so it keeps working without any policies. Then check that nothing is left open; this
must return no rows:

```sql
select relname from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r'
  and (not relrowsecurity or has_table_privilege('anon', oid, 'select'));
```

Ownership between users is enforced in the app, in every query. RLS here closes the public API;
it does not replace those checks.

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
4. Nothing to import: the server downloads the Upstox instrument list when it first needs it,
   to map symbols to `NSE_EQ|ISIN` keys, and refreshes it every 6 hours. It must be able to reach
   `assets.upstox.com`.
5. Broker page → "Connect Upstox" → official OAuth login → token stored AES-256-GCM encrypted.
6. Tokens expire daily (~3:30 AM IST): reconnect from the broker page when prompted.

### 3. Live trading (requires every gate + external approvals)

Checklist (all must be true; enforced where technically possible, audited always):

1. `LIVE_TRADING_ENABLED=true` in the server env (platform master switch).
2. `DEMO_MODE=false`.
3. **Try it with a real Upstox account and one share first.** The adapter follows the Upstox v3 order
   docs and is tested against a fake Upstox, but it has never placed an order on a real account.
   Upstox may refuse orders from an IP address that is not registered with your app (error
   `UDAPI1154`), and Vercel functions have no fixed outgoing IP address.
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
   without an email server. Anyone can then register any address, so the app never treats a
   "confirmed" email as proof: an older account is attached only after its old password or a
   link from a password-reset email. For production, configure custom SMTP in Supabase, set
   `mailer_autoconfirm=false`, and password-reset / verification emails will be delivered.
5. Key code: `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`,
   `src/lib/auth/session.ts`, `src/proxy.ts`, `src/app/auth/callback/route.ts`.
6. RLS is required, see A.2.

### 5. Rate limiting with several instances

Nothing to set up. Limits are counted in the `DailyRateLimit` table, so all instances share them.
If the database cannot be reached, each instance falls back to its own in-memory limit. The cron
tick removes old counters.

---

## Docker (local parity)

```bash
docker compose up --build     # builds the app, SQLite profile, port 3000
```

Set `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env` first; Compose stops with a message when one is missing.
The two `NEXT_PUBLIC_*` values are built into the image, so rebuild after changing them.

```bash
# Optional Postgres, bound to localhost only. Needs POSTGRES_PASSWORD in your shell or .env.
docker compose --profile postgres up postgres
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
  for example `{"token":"<generated-token>","symbol":"RELIANCE","side":"BUY","quantity":5,"id":"{{timenow}}"}`.
  The token is shown only once and stored as a hash. Always PAPER orders.
  `quantity` must be a whole number; anything else is refused. Leave it out to use the default
  size (as many shares as your max order value and cash allow). `id` must differ per alert:
  `{{timenow}}` does that. A repeated `id` returns the first order instead of trading again.
- **Alert channels** (optional, free tiers available):
  - Email: set `SMTP_URL` (and `MAIL_FROM`). Users can turn email alerts on/off in Settings.
  - Telegram: set `TELEGRAM_BOT_TOKEN` (from @BotFather). Users enter their chat ID in Settings.
- **Public sharing**: *Share* on a backtest publishes it at `/strategies/<slug>`; the
  `/strategies` page lists all shared runs and lets signed-in users copy one into their lab.
- **Database**: the migration adds `User.telegramChatId`, `User.emailAlertsEnabled`,
  `User.webhookToken`, `BacktestRun.isPublic`, `BacktestRun.publicSlug`,
  `BacktestRun.description`, `SavedStrategy.{symbol,rulesJson,autoPaper,lastAutoBar,lastAutoAt}`
  and the extra `AlertKind` values. Run `npx prisma db push` against any new database.
