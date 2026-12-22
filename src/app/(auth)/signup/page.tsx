"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { api } from "@/lib/client/api";
import { passwordIssues } from "@/lib/auth/password";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptRisk, setAcceptRisk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyUrl, setVerifyUrl] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const issues = passwordIssues(password);
    if (issues.length) {
      setError(`Password needs ${issues.join(", ")}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ needsVerification?: boolean; demo?: boolean; verifyUrl?: string }>("/api/auth/signup", {
        method: "POST",
        body: { name, email, password, acceptRisk },
      });
      if (res.demo && res.verifyUrl) {
        setVerifyUrl(res.verifyUrl);
      } else if (res.needsVerification) {
        toast.success("Account created — check your email to verify");
        router.push("/verify-email?pending=1");
      } else {
        toast.success("Account created");
        router.push("/onboarding");
      }
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (verifyUrl) {
    return (
      <Card>
        <CardHeader>
          <h1 className="text-lg font-semibold tracking-tight">Almost there</h1>
          <CardDescription>
            Demo mode: emails are not sent. Use the link below to verify your address.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <a href={verifyUrl} className="break-all rounded-md bg-secondary p-3 text-sm text-primary underline">
            Verify my email now →
          </a>
          <p className="text-xs text-muted-foreground">
            In production (SMTP configured), this arrives by email and is never shown on-screen.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <h1 className="text-lg font-semibold tracking-tight">Create your account</h1>
        <CardDescription>Free · demo mode · no broker credentials needed</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name">Full name</Label>
            <Input id="name" name="name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" spellCheck={false} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="new-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-describedby="pw-hint" />
            <p id="pw-hint" className="text-xs text-muted-foreground">
              At least 10 characters with upper, lower and a digit.
            </p>
          </div>
          <label className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
            <input name="accept-risk" type="checkbox" checked={acceptRisk} onChange={(e) => setAcceptRisk(e.target.checked)} className="mt-0.5" />
            <span>
              <ShieldAlert className="mb-0.5 inline h-3.5 w-3.5" aria-hidden /> I understand TradeMind AI is a research
              tool, not investment advice. Markets carry risk of loss; backtests and demo data are not
              predictions. I have read the{" "}
              <Link href="/legal/risk-disclosure" className="underline">risk disclosure</Link>.
            </span>
          </label>
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
          <Button type="submit" disabled={busy || !acceptRisk}>{busy ? "Creating…" : "Create account"}</Button>
        </form>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Already have an account? <Link href="/login" className="text-primary hover:underline">Sign in</Link>
        </p>
      </CardContent>
    </Card>
  );
}
