# Assumptions & Decisions

Recorded per the project brief: where something was ambiguous, the most sensible option was
chosen and documented here. None of these require user credentials.

## Data

1. **`DATA_SOURCE=demo` is fully simulated.** No real market data source works with zero credentials
   and free licensing for redistribution. This is not the default: `DATA_SOURCE=yahoo` fetches
   Yahoo Finance data. The seed generates a deterministic (mulberry32 PRNG),
   reproducible ~4.2-year daily OHLCV series per symbol for 61 real NSE/BSE large/mid-cap names
   and the 3 headline indices, ending near plausible price anchors. Everything carries the
   `DEMO_SIMULATED` label and is never presented as broker data.
2. **Volume is simulated** (indices carry none); day-change is computed against the last daily
   close, not a real previous close.
3. **Missing-day heuristic**: >15 non-weekend gaps beyond typical exchange holidays are flagged
   as data gaps in the UI/backtest warnings.

## Backtesting

4. **Charge rates are indicative defaults** (brokerage min(₹20, 0.03%), STT 0.1% delivery both
   sides / 0.025% intraday sell, NSE exchange fee 0.00297%, SEBI ₹10/crore, GST 18%, stamp duty
   0.015% delivery buys). They are user-editable config; the UI tells users to verify against
   their broker's charge sheet. Rates drift over time — treat as a model, not a tariff.
5. **Risk-free rate 6% annualised** for Sharpe/Sortino (roughly India's short-end); configurable.
6. **Trading-day count fixed at 252/year** for annualisation.
7. **Overfitting heuristic**: warning when test Sharpe < 0.3 × train Sharpe OR test CAGR < 0.3 ×
   train CAGR (≥3 test trades required); plus a parameter-sensitivity spread warning (>40pp CAGR
   across the swept grid). Simple, transparent, documented in-UI.
8. **Survivorship bias**: the static instrument list contains today's listed names; delisted
   companies are absent. This is surfaced as a standing warning on every result.
9. **Long-only, single position, no pyramiding** — keeps the engine honest and explainable.
10. **Momentum rotation** is implemented as single-symbol relative momentum vs the benchmark
    (transparent) rather than a cross-sectional rotation universe, which would require a shared
    backtest context per symbol and obscure per-signal reasoning.

## Orders & safety

11. **Paper fills**: MARKET orders fill immediately at the simulated quote ±0.05% paper
    slippage; LIMIT orders rest in `ACCEPTED` and fill when the simulated feed touches the limit
    (checked by the cron tick, and whenever the user opens their orders or portfolio).
12. **Live mode**: additionally restricted to LIMIT orders via schema validation. The platform
    flag `LIVE_TRADING_ENABLED=false` silently downgrades any LIVE request to PAPER and is
    audited. Three gates total: env flag, per-user kill switch, per-order confirmation.
    The kill switch and the value, exposure and loss limits do not block a manual sell of shares
    the user already holds, so a safety control can never trap someone in a position. The kill
    switch stops strategies and webhooks completely.
13. **Broker timeout handling**: when the broker's answer is unclear (timeout, 429, 5xx, or no order
    id), the order stays open as "not confirmed". The reconciler then looks for it at the broker by
    its tag, which is our order id. No blind resubmission.
14. **Daily loss limit** counts realised P&L booked today (conservative; unrealised P&L is shown
    in the UI but not auto-enforced).

## Auth & infrastructure

15. **Supabase Auth handles email/password authentication** in all modes; the local `User` row is
    mirrored for app data. A Supabase Auth URL and anon key are required. SMTP is optional but
    Supabase email confirmation/recovery must be configured; bcrypt remains for legacy-account
    migration.
16. **Rate limits are counted in the database**, so they hold across serverless instances. An
    in-memory limit takes over when the database cannot be reached.
17. **RLS note**: demo mode enforces ownership in every query via Prisma `userId` filters and
    server-side session checks. On Supabase, RLS must also be turned on to close the public REST
    API (DEPLOY.md, A.2).
18. **Docker**: SQLite volume profile is the default; compose also documents an optional local
    Postgres for parity with Supabase.

## Broker API (Upstox)

19. **Checked against the official docs** (2026-12-23): `POST /v3/order/place` and
    `DELETE /v3/order/cancel` on `api-hft.upstox.com` (the v2 versions are deprecated),
    `GET /v2/order/retrieve-all`, `GET /v2/order/details`, `GET /v2/portfolio/short-term-positions`,
    `GET /v2/portfolio/long-term-holdings`, `GET /v2/user/get-funds-and-margin`,
    `GET /v2/market-quote/quotes`, and the NSE instrument list. The OAuth and historical-candle
    endpoints were checked on 2026-12-20.
20. **Not yet run against a real Upstox account.** The tests use a fake Upstox built from those
    docs. Place one small order by hand before enabling LIVE for anyone.
