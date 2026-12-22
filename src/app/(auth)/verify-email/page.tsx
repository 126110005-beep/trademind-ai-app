"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { api } from "@/lib/client/api";

export default function VerifyEmailPage() {
  const [state, setState] = useState<"loading" | "pending" | "done" | "error">("loading");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((j: { user?: { emailVerified?: boolean } } | null) => {
        if (!alive) return;
        setState(j?.user?.emailVerified ? "done" : "pending");
      })
      .catch(() => {
        if (alive) setState("pending");
      });
    return () => {
      alive = false;
    };
  }, []);

  const resend = async () => {
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ message: string }>("/api/auth/resend-verification", {
        method: "POST",
        body: { email },
      });
      setMessage(result.message);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <h1 className="text-lg font-semibold tracking-tight">Email verification</h1>
        <CardDescription>
          {state === "done"
            ? "Your email address is verified."
            : "Open the verification link from your email to activate your account."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid place-items-center gap-4 py-6 text-center">
        {state === "loading" && <p className="text-sm text-muted-foreground">Checking your account…</p>}
        {state === "pending" && (
          <>
            <p className="text-sm text-muted-foreground">
              We sent a verification link to your email. After you open it, come back to this page.
            </p>
            <div className="grid w-full max-w-sm gap-1.5 text-left">
              <Label htmlFor="verification-email">Email address</Label>
              <Input
                id="verification-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            {message && <p className="text-sm text-muted-foreground">{message}</p>}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" disabled={busy || !email.trim()} onClick={resend}>
                {busy ? "Sending…" : "Resend verification email"}
              </Button>
              <Link href="/login"><Button variant="ghost">Back to sign in</Button></Link>
            </div>
          </>
        )}
        {state === "done" && (
          <>
            <CheckCircle2 className="h-10 w-10 text-success" aria-hidden />
            <p className="font-medium">Email verified</p>
            <Link href="/onboarding"><Button>Continue to onboarding</Button></Link>
          </>
        )}
        {state === "error" && (
          <>
            <XCircle className="h-10 w-10 text-danger" aria-hidden />
            <p className="text-sm text-danger">{message}</p>
            <Link href="/login"><Button variant="outline">Back to sign in</Button></Link>
          </>
        )}
      </CardContent>
    </Card>
  );
}
