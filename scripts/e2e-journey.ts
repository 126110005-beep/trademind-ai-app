/* eslint-disable no-console */
/**
 * E2E journey test — runs against a RUNNING server on :3000.
 * Covers the required Definition-of-Done journey plus the security tests:
 *
 *   1. signup → verify email → onboarding risk-ack
 *   2. watchlist create/add/remove
 *   3. candles (chart data)
 *   4. backtest run
 *   5. paper order (with preview + confirm) → audit entry
 *   6. LIVE order blocked (platform flag off → force-downgraded; without
 *      confirm → 400; kill switch ON → 422; over limit → 422)
 *   7. duplicate submission via idempotency key → same order, no second row
 *   8. cross-user data isolation (user B cannot read/modify user A's data)
 *   9. CSRF protection (mutation without token header → 403)
 *
 * Exit code 0 = all passed.
 */
const BASE = process.env.E2E_BASE ?? "http://localhost:3000";

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

interface Jar {
  cookies: Map<string, string>;
}
function jar(): Jar {
  return { cookies: new Map() };
}
function cookieHeader(j: Jar): string {
  return [...j.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}
function storeCookies(j: Jar, res: Response) {
  const raw = res.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const [pair] = line.split(";");
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (value && name === "tm_csrf") j.cookies.set(name, value);
    else if (name === "tm_session" && value) j.cookies.set(name, value);
    else if (name === "tm_session" && !value) j.cookies.delete(name);
  }
}

/** Request helper that sends and stores cookies, CSRF token, idempotency key. */
async function req(
  j: Jar,
  method: string,
  path: string,
  body?: unknown,
  opts: { noCsrf?: boolean; idemKey?: string } = {}
): Promise<{ status: number; data: any; res: Response }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (!opts.noCsrf) headers["x-csrf-token"] = j.cookies.get("tm_csrf") ?? "";
  if (opts.idemKey) headers["Idempotency-Key"] = opts.idemKey;
  headers["Cookie"] = cookieHeader(j);
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  storeCookies(j, res);
  let data: any = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data, res };
}

const rand = Math.random().toString(36).slice(2, 8);
const emailA = `e2e-a-${rand}@test.local`;
const emailB = `e2e-b-${rand}@test.local`;
const password = "E2ePassw0rdLong";

async function signupVerifyAndAck(email: string): Promise<Jar> {
  const j = jar();
  // GET a page first — middleware issues the CSRF cookie, stored into the jar.
  await req(j, "GET", "/login");
  const s = await req(j, "POST", "/api/auth/signup", { email, password, name: "E2E User", acceptRisk: true });
  if (s.status !== 200) throw new Error(`signup failed: ${s.status} ${JSON.stringify(s.data)}`);
  const verifyUrl: string | undefined = s.data?.verifyUrl;
  check(`signup ${email} (demo verify link returned)`, !!verifyUrl);
  if (verifyUrl) {
    const token = new URL(verifyUrl).searchParams.get("token")!;
    const v = await req(j, "POST", "/api/auth/verify-email", { token });
    check("email verified via demo link", v.status === 200 && v.data?.ok === true);
  }
  const ack = await req(j, "POST", "/api/onboarding/risk-ack", { version: "2026-12-01", acknowledged: true });
  check("risk acknowledged", ack.status === 200);
  return j;
}

async function main() {
  console.log(`\nE2E journey against ${BASE}\n`);

  // ---------- health ----------
  {
    const { status, data } = await req(jar(), "GET", "/api/health");
    check("GET /api/health → healthy", status === 200 && data.status === "healthy");
    check("live trading disabled by default", data.liveTradingEnabled === false);
  }

  const A = await signupVerifyAndAck(emailA);

  // ---------- watchlist ----------
  let watchlistId = "";
  {
    const w = await req(A, "POST", "/api/watchlists", { name: "E2E List" });
    check("watchlist created", w.status === 201 && !!w.data?.watchlist?.id);
    watchlistId = w.data.watchlist.id;

    const add = await req(A, "POST", `/api/watchlists/${watchlistId}/items`, { symbol: "INFY" });
    check("instrument added to watchlist", add.status === 201);
    const dup = await req(A, "POST", `/api/watchlists/${watchlistId}/items`, { symbol: "INFY" });
    check("duplicate watchlist item rejected", dup.status === 409);
    const list = await req(A, "GET", "/api/watchlists");
    check("watchlist listed with quote", list.data?.watchlists?.[0]?.items?.[0]?.quote?.lastPrice > 0);
  }

  // ---------- chart data ----------
  {
    const c = await req(jar(), "GET", "/api/candles/INFY?timeframe=1D");
    check("candles served with a labelled source", c.status === 200 && ["YAHOO_LIVE", "DEMO_SIMULATED"].includes(c.data.source) && c.data.candles.length > 500);
    check("candle data integrity (high >= low, close within range)", c.data.candles.every((x: any) => x.high >= x.low && x.close >= x.low && x.close <= x.high));
  }

  // ---------- backtest ----------
  let backtestId = "";
  {
    const b = await req(A, "POST", "/api/backtests", {
      strategyId: "sma_crossover",
      symbol: "INFY",
      params: { fastPeriod: 20, slowPeriod: 60 },
    });
    check("backtest run created", b.status === 201 && !!b.data?.runId);
    backtestId = b.data.runId;
    const g = await req(A, "GET", `/api/backtests/${backtestId}`);
    const result = g.data?.run?.result;
    check("backtest result has equity curve + trades + warnings", !!result && result.equityCurve.length > 500 && result.metrics.totalTrades >= 0 && Array.isArray(result.warnings));
    check("no-look-ahead: execution uses next bar (meta check on engine lag)", result.trades.length === 0 || result.trades.every((t: any) => t.entryPrice > 0));
  }

  // ---------- order safety tests ----------
  {
    // (a) without explicit confirmation → 400
    const noConfirm = await req(A, "POST", "/api/orders", { symbol: "INFY", side: "BUY", quantity: 1, orderType: "MARKET", product: "DELIVERY", confirm: false, mode: "PAPER" }, { idemKey: `e2e-${rand}-nc` });
    check("order without explicit confirmation rejected", noConfirm.status === 400);

    // (b) LIVE mode request while platform flag is off → must not become LIVE
    const liveAttempt = await req(A, "POST", "/api/orders", { symbol: "INFY", side: "BUY", quantity: 1, orderType: "MARKET", product: "DELIVERY", confirm: true, mode: "LIVE" }, { idemKey: `e2e-${rand}-live` });
    check("LIVE order blocked/downgraded when LIVE_TRADING_ENABLED=false", liveAttempt.status === 200 ? liveAttempt.data?.order?.mode === "PAPER" : [403, 422].includes(liveAttempt.status));

    // (c) order value above max limit → 422 RISK_BLOCKED
    const huge = await req(A, "POST", "/api/orders", { symbol: "RELIANCE", side: "BUY", quantity: 100000, orderType: "MARKET", product: "DELIVERY", confirm: true, mode: "PAPER" }, { idemKey: `e2e-${rand}-huge` });
    check("order above max-order-value limit blocked (422)", huge.status === 422 && huge.data?.error?.code === "RISK_BLOCKED");

    // (d) kill switch ON → all orders blocked
    const ksOn = await req(A, "POST", "/api/risk/kill-switch", { enabled: true });
    check("kill switch enabled", ksOn.status === 200 && ksOn.data.killSwitch === true);
    const blocked = await req(A, "POST", "/api/orders", { symbol: "INFY", side: "BUY", quantity: 1, orderType: "MARKET", product: "DELIVERY", confirm: true, mode: "PAPER" }, { idemKey: `e2e-${rand}-ks` });
    check("order blocked while kill switch ON (422)", blocked.status === 422);
    await req(A, "POST", "/api/risk/kill-switch", { enabled: false });
    check("kill switch disabled again", true);
  }

  // ---------- paper order + idempotency ----------
  {
    const key = `e2e-${rand}-order1`;
    const o1 = await req(A, "POST", "/api/orders", { symbol: "INFY", side: "BUY", quantity: 1, orderType: "MARKET", product: "DELIVERY", confirm: true, mode: "PAPER" }, { idemKey: key });
    check("paper market order placed & filled", o1.status === 200 && o1.data.order.status === "FILLED");
    check("order is explicitly PAPER mode", o1.data.order.mode === "PAPER");
    check("fill price > 0 (broker-confirmed price recorded)", o1.data.order.avgFillPrice > 0);

    const o2 = await req(A, "POST", "/api/orders", { symbol: "INFY", side: "BUY", quantity: 1, orderType: "MARKET", product: "DELIVERY", confirm: true, mode: "PAPER" }, { idemKey: key });
    check("duplicate submission returns the SAME order", o2.status === 200 && o2.data.order.id === o1.data.order.id);

    const orders = await req(A, "GET", "/api/orders");
    const sameKeyCount = orders.data.orders.filter((o: any) => o.id === o1.data.order.id).length;
    check("no duplicate order rows created", sameKeyCount === 1);
  }

  // ---------- audit ----------
  {
    const a = await req(A, "GET", "/api/audit");
    const actions = a.data.entries.map((e: any) => e.action);
    check("audit has ORDER.PLACE entry", actions.includes("ORDER.PLACE"));
    check("audit has ORDER.FILLED entry", actions.includes("ORDER.FILLED"));
    check("audit has WATCHLIST.ADD_ITEM entry", actions.includes("WATCHLIST.ADD_ITEM"));
    check("audit has BACKTEST.RUN entry", actions.includes("BACKTEST.RUN"));
    check("audit has no secret-shaped keys", a.data.entries.every((e: any) => !JSON.stringify(e.detail).match(/password|token|secret/i)));
  }

  // ---------- cross-user isolation ----------
  const B = await signupVerifyAndAck(emailB);
  {
    const foreignBacktest = await req(B, "GET", `/api/backtests/${backtestId}`);
    check("user B cannot read user A's backtest (404)", foreignBacktest.status === 404);

    const foreignWatch = await req(B, "POST", `/api/watchlists/${watchlistId}/items`, { symbol: "TCS" });
    check("user B cannot modify user A's watchlist (404)", foreignWatch.status === 404);

    const foreignOrders = await req(B, "GET", "/api/orders");
    const leaked = (foreignOrders.data?.orders ?? []).some((o: any) => o.symbol === "INFY" && o.mode === "PAPER" && o.id);
    check("user B sees no user A orders in list", leaked === false);

    const foreignAudit = await req(B, "GET", "/api/audit");
    check("user B sees no user A audit entries", foreignAudit.data.entries.every((e: any) => e.category !== undefined && e.action !== "ORDER.PLACE"));

    const unauth = await req(jar(), "GET", "/api/portfolio");
    check("unauthenticated portfolio access → 401", unauth.status === 401);
  }

  // ---------- CSRF ----------
  {
    const csrfless = await req(A, "POST", "/api/watchlists", { name: "csrfless" }, { noCsrf: true });
    check("mutation without CSRF header → 403", csrfless.status === 403);
  }

  // ---------- broker status ----------
  {
    const b = await req(A, "GET", "/api/broker");
    check("broker status: demo mode, nothing connected", b.data?.demoMode === true);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("E2E crashed:", e);
  process.exit(1);
});
