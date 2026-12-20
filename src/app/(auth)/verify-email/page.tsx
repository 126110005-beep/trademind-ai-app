"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { api } from "@/lib/client/api";

function VerifyInner() {
  const params = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const verify = useCallback(async (t: string) => {
    setState("busy");
    try {
      await api("/api/auth/verify-email", { method: "POST", body: { token: t } });
      setState("done");
    } catch (e) {
      setMessage((e as Error).message);
      setState("error");
    }
  }, []);

  useEffect(() => {
    if (token) void verify(token);
  }, [token, verify]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email verification</CardTitle>
        <CardDescription>
          {token ? "Checking your verification link…" : "Open the verification link from your email (or the demo-mode link shown after signup)."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid place-items-center gap-4 py-6 text-center">
        {state === "busy" && <p className="text-sm text-muted-foreground">Verifying…</p>}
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
            <Link href="/settings"><Button variant="outline">Request a new link from settings</Button></Link>
          </>
        )}
        {!token && <Link href="/login"><Button variant="outline">Back to sign in</Button></Link>}
      </CardContent>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyInner />
    </Suspense>
  );
}
