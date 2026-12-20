export const metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">Terms of use</h1>
      <p className="mt-1 text-sm text-muted-foreground">Version 2026-12-01</p>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
        <p><b className="text-foreground">1. Acceptance.</b> By creating an account or using TradeMind AI you accept these terms and the Risk Disclosure. If you do not accept them, do not use the service.</p>
        <p><b className="text-foreground">2. Eligibility.</b> You must be legally able to access financial research tools in your jurisdiction. The product is oriented to Indian users (NSE/BSE) but makes no claim of regulatory suitability.</p>
        <p><b className="text-foreground">3. Your account.</b> Keep your credentials confidential. You are responsible for activity under your account. We may suspend accounts that abuse the service or attempt to access other users&apos; data.</p>
        <p><b className="text-foreground">4. Demo-first.</b> The service operates in demo/paper mode by default. Live-trading features, if enabled by the operator, require your separate, explicit opt-in and are subject to the Risk Disclosure.</p>
        <p><b className="text-foreground">5. Data.</b> You retain ownership of content you create (watchlists, saved strategies). You grant us the limited right to store and process it to operate the service. You may export or delete your data at any time from Settings.</p>
        <p><b className="text-foreground">6. No advice.</b> The service provides tooling only. See the Risk Disclosure for the full scope of what the service does not do.</p>
        <p><b className="text-foreground">7. Availability.</b> The service is provided on free-tier infrastructure and may be unavailable, delayed or modified without notice.</p>
        <p><b className="text-foreground">8. Changes.</b> These terms may be updated; material changes will be surfaced in-app. Continued use constitutes acceptance.</p>
      </div>
    </div>
  );
}
