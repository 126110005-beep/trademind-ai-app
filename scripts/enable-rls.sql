-- TradeMind AI — enable Row Level Security on every app table (Supabase Postgres).
--
-- WHY: tables created by `prisma db push` inherit Supabase's default privileges,
-- which grant the `anon` role (used by the public publishable/anon key) full
-- access. Without RLS, anyone with the public key can read every row of every
-- table through the REST API. Verified 2026-12-21: User, Order, AuditLog, Fill,
-- Position, BrokerConnection, Session and more were anon-readable.
--
-- HOW TO RUN (pick one):
--   1. Supabase dashboard → SQL editor → paste and run this file.
--   2. From your machine, with the pooled connection string:
--        npx prisma db execute --file scripts/enable-rls.sql \
--          --url "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres"
--
-- SAFETY: the app connects as the table owner (postgres role), and table owners
-- are exempt from RLS unless FORCE ROW LEVEL SECURITY is set — so the app keeps
-- working unchanged. `service_role` has BYPASSRLS. The `anon`/`authenticated`
-- roles (public key, PostgREST) get zero rows and zero writes until real
-- policies are added — which is exactly the intent.
--
-- Add per-user policies later if you want PostgREST-level access (see DEPLOY.md);
-- the app itself never queries through anon.

alter table "User"              enable row level security;
alter table "Session"           enable row level security;
alter table "VerificationToken" enable row level security;
alter table "Instrument"        enable row level security;
alter table "Candle"            enable row level security;
alter table "Watchlist"         enable row level security;
alter table "WatchlistItem"     enable row level security;
alter table "BacktestRun"       enable row level security;
alter table "SavedStrategy"     enable row level security;
alter table "Order"             enable row level security;
alter table "Fill"              enable row level security;
alter table "Position"          enable row level security;
alter table "PortfolioAccount"  enable row level security;
alter table "AuditLog"          enable row level security;
alter table "Alert"             enable row level security;
alter table "Notification"      enable row level security;
alter table "RiskSetting"       enable row level security;
alter table "BrokerConnection"  enable row level security;
alter table "DailyRateLimit"    enable row level security;

-- Explicitly deny PostgREST roles; RLS remains the final row-level gate.
-- The application role/table owner is deliberately unchanged.
revoke all on table
  "User", "Session", "VerificationToken", "Instrument", "Candle",
  "Watchlist", "WatchlistItem", "BacktestRun", "SavedStrategy", "Order",
  "Fill", "Position", "PortfolioAccount", "AuditLog", "Alert",
  "Notification", "RiskSetting", "BrokerConnection", "DailyRateLimit"
from anon, authenticated;

-- Verification query (run with the anon key afterwards — every table must
-- answer with zero rows):
--   curl -s "$SUPABASE_URL/rest/v1/User?select=id&limit=1" \
--     -H "apikey: <publishable-key>" -H "Authorization: Bearer <publishable-key>"
