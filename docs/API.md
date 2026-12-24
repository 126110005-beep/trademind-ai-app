# TradeMind AI — REST API

All endpoints return JSON. Errors use `{ "error": { "code", "message", ... } }` with an HTTP
status. Mutating requests require the CSRF double-submit header `x-csrf-token` matching the
`tm_csrf` cookie; authenticated endpoints also require a session. Caching is disabled on all API responses.

Data provenance: every market-data response includes `source` (e.g. `DEMO_SIMULATED`) and `asOf`.

## Health
- `GET /api/health` — config validation, DB ping, market status, demo/live flags. Status `200` when
  healthy, `503` when the configuration is invalid or the database does not answer.

## Auth
- `POST /api/auth/signup` `{email, password, name, acceptRisk:true}` → account; returns whether email confirmation is required.
- `POST /api/auth/login` `{email, password}` → session.
- `POST /api/auth/logout`.
- `POST /api/auth/resend-verification` `{email}` → uniform response (rate limited 3/h).
- `POST /api/auth/forgot-password` `{email}` → uniform response; sends a recovery email when the account exists.
- `POST /api/auth/reset-password` `{password}` — requires the recovery session established by the Supabase callback.
- `GET /auth/callback?code=...` — exchanges the Supabase email-confirmation or recovery code, then redirects to the requested same-origin path.
- `GET /api/auth/me` — current user.

## Onboarding / account
- `POST /api/onboarding/risk-ack` `{version, acknowledged:true}`.
- `PUT /api/settings/profile` `{name}`.
- `POST /api/settings/password` `{currentPassword, newPassword}`.
- `GET /api/settings/export` — full JSON data export (download).
- `POST /api/account/delete` `{email, password, confirm:"DELETE"}` — anonymises the account; removes broker
  tokens, alerts, the webhook token and public backtests; cancels open paper orders. `409 OPEN_LIVE_ORDERS`
  while a live order is open.
- `GET /api/settings/notifications` · `PUT /api/settings/notifications {telegramChatId, emailAlertsEnabled}`
- `POST /api/settings/notify-test` — sends a test alert over the configured channels.
- `POST /api/settings/webhook-token` — creates a new webhook token (shown once) and invalidates the old one.

## Market data
- `GET /api/instruments?q=&limit=` — instrument universe.
- `GET /api/quotes?symbols=A,B,C` — up to 60 quotes.
- `GET /api/candles/:symbol?timeframe=1D|1W|1M` — OHLCV + source + missing-bar count.
- `GET /api/market/status` — IST market clock (PRE_OPEN/OPEN/CLOSED/WEEKEND).
- `GET /api/market/indices` — NIFTY50/BANKNIFTY/SENSEX + 30-day sparkline.
- `GET /api/market/movers` — top gainers/losers (simulated).

## Watchlists
- `GET /api/watchlists` · `POST /api/watchlists {name}` · `DELETE /api/watchlists/:id`
- `POST /api/watchlists/:id/items {symbol}` · `DELETE /api/watchlists/:id/items/:itemId`
- `POST /api/watchlists/:id/reorder {order:[itemIds]}`

## Backtests
- `POST /api/backtests {strategyId, symbol, params?, config?, label?}` → runs engine, persists run, returns result + runId. Rate limited 20/10min.
- `GET /api/backtests/list` · `GET /api/backtests/:id` (owner-only) · `DELETE /api/backtests/:id`.
- `POST /api/backtests/:id/share {shared, description?}` → `{shared, slug, url}`. Publishes or unpublishes a run.
- `GET /api/public/backtests/:slug` — a shared run, no sign-in needed. Never includes the owner.
- `POST /api/public/backtests/:slug/copy` → saves a shared strategy to your own list. Rate limited 10/10min.

Strategies: `sma_crossover`, `rsi_mean_reversion`, `donchian_breakout`, `momentum_rotation`, `bollinger_reversion`.
Config fields (all defaulted, see `src/lib/validation.ts`): `initialCapital`, `positionSizePct`,
`slippagePct`, `brokerage{}`, `stt{}`, `exchangeFeePct`, `sebiFeePerCrore`, `gstPct`,
`stampDutyPct`, `product`, `benchmark`, `riskFreePct`, `trainTestSplitPct`,
`walkForward{enabled,windows}`, `sensitivity{enabled,steps}`.
Send `strategyId: "custom"` with `customRules` for a no-code strategy.

## Saved strategies
- `GET /api/strategies` — your saved strategies, newest first.
- `POST /api/strategies {name, strategyId, symbol, params?, customRules?, autoPaper?}` → `201`. At most 50 per user.
- `PATCH /api/strategies/:id {name?, autoPaper?}` — `autoPaper: true` lets the cron tick place PAPER orders from it.
- `DELETE /api/strategies/:id`

## Orders
- `POST /api/orders` — headers: `Idempotency-Key` (required, 8–64 chars). Body:
  `{symbol, side, quantity, orderType: MARKET|LIMIT, product: DELIVERY|INTRADAY, limitPrice?, confirm: true, mode: PAPER|LIVE}`.
  Gates: CSRF, rate limit, email verified, kill switch, live-flag (LIVE downgrades to PAPER when
  disabled), max order value, max gross exposure, daily loss limit, orders/day, funds.
  Selling shares you hold is exempt from the kill switch and the value, exposure and loss limits.
  Responses reflect broker truth only; failures are explicit (`BROKER_FAILED` → reconcile).
  Send the same key again after a timeout or a 5xx: you get the first order back, not a second one. The same
  key with a different order gives `409 IDEMPOTENCY_MISMATCH`.
- `GET /api/orders?status=` · `GET /api/orders/:id`
- `POST /api/orders/cancel {orderId}` → `{ok, status, filledQty, message}`. Only orders that are still open. For a
  live order `ok` is `false` until the broker confirms the cancel, or when it filled first.
- `POST /api/orders/estimate {symbol, side, quantity, orderType, product, limitPrice?}` — preview + indicative charges.

## Portfolio & risk
- `GET /api/portfolio` — cash, positions with marks, sector exposure, open orders, fills.
- `GET /api/risk` · `PUT /api/risk {maxOrderValue, maxGrossExposure, dailyLossLimit, maxOrdersPerDay}`
- `POST /api/risk/kill-switch {enabled}`.

## Broker
- `GET /api/broker` — connection status + OAuth config presence + permissions explanation.
- `POST /api/broker/upstox/authorize` → `authorizeUrl` (demo mode explains instead).
- `GET /api/broker/upstox/callback?code=` — OAuth redirect target; token encrypted at rest.
- `POST /api/broker/revoke` — destroys stored ciphertext.

## Alerts / notifications / audit
- `GET /api/alerts` · `POST /api/alerts {symbol, kind: PRICE_ABOVE|PRICE_BELOW|RSI_ABOVE|RSI_BELOW, threshold}` · `DELETE /api/alerts/:id`
- `POST /api/notifications/read`
- `GET /api/audit?category=&cursor=` — append-only trail (owner-scoped).
- `POST /api/webhooks/tradingview` — accepts a token in the JSON `token` field or an
  `Authorization: Bearer` header; query-string tokens are rejected. Generated tokens are
  returned once and stored as SHA-256 hashes. TradingView alert messages must include the
  generated token in their JSON body. Body: `{token, symbol, side: BUY|SELL, quantity?, product?, id?}`.
  - `400 INVALID_QUANTITY` when `quantity` is present but not a whole number from 1 to 100000. Without it, the
    default size is used.
  - The same `id` again returns the first order with `duplicate: true`; the same `id` for a different order gives
    `409 ALERT_ID_REUSED`.

## Cron
- `GET /api/cron/tick` — `Authorization: Bearer $CRON_SECRET`. Fills pending paper limits, evaluates alerts, writes notifications.

## Demo inbox (DEMO_MODE only)
- `GET /api/demo-inbox?email=` — signed-in users can view their own pending legacy-token metadata (never the tokens themselves).
