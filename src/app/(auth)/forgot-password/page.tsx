"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { api } from "@/lib/client/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [resetUrl, setResetUrl] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ message: string; demo?: boolean; resetUrl?: string }>("/api/auth/forgot-password", {
        method: "POST",
        body: { email },
      });
      setSent(true);
      setMessage(res.message);
      setResetUrl(res.resetUrl ?? null);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reset your password</CardTitle>
        <CardDescription>We never reveal whether an email is registered.</CardDescription>
      </CardHeader>
      <CardContent>
        {sent ? (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">{message}</p>
            {resetUrl && (
              <>
                <a href={resetUrl} className="break-all rounded-md bg-secondary p-3 text-sm text-primary underline">
                  Open reset link (demo mode) →
                </a>
                <p className="text-xs text-muted-foreground">Demo mode: no real email is sent.</p>
              </>
            )}
            <Link href="/login" className="text-sm text-primary hover:underline">Back to sign in</Link>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy}>{busy ? "Generating…" : "Generate reset link"}</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
