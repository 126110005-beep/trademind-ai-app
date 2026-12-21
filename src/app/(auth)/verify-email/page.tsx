"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { api } from "@/lib/client/api";

export default function VerifyEmailPage() {
  const [state, setState] = useState<"loading" | "pending" | "done" | "error">("loading");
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
      await api("/api/auth/resend-verification", { method: "POST" });
      setMessage("Verification email sent. Check your inbox.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email verification</CardTitle>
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
            {message && <p className="text-sm text-muted-foreground">{message}</p>}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" disabled={busy} onClick={resend}>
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
