export const metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">Privacy</h1>
      <p className="mt-1 text-sm text-muted-foreground">Version 2026-12-01</p>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
        <p><b className="text-foreground">What we store.</b> Your email, name, a bcrypt hash of your password, and the content you create: watchlists, saved strategy parameters, backtest results, paper orders, alerts, and an append-only audit trail of your actions.</p>
        <p><b className="text-foreground">What we never store.</b> Broker passwords are never collected. Broker OAuth tokens, when you connect a broker, are encrypted with AES-256-GCM before storage and never logged. Card or payment data is not collected (demo mode is free).</p>
        <p><b className="text-foreground">Cookies.</b> One HttpOnly session cookie and one CSRF cookie. No advertising or third-party tracking cookies.</p>
        <p><b className="text-foreground">Your controls.</b> Export all data as JSON and delete your account from Settings → Privacy & data. Deletion anonymises your identity immediately.</p>
        <p><b className="text-foreground">Security.</b> Ownership checks on every query, server-side validation, rate limiting, security headers, structured logs with automatic secret redaction, and append-only audit logging.</p>
        <p><b className="text-foreground">Contact.</b> privacy@trademind.example</p>
      </div>
    </div>
  );
}
