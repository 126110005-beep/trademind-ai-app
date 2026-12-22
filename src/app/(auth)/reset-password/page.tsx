"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { api } from "@/lib/client/api";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/reset-password", { method: "POST", body: { password } });
      setDone(true);
      toast.success("Password updated — sign in with your new password");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <h1 className="text-lg font-semibold tracking-tight">Choose a new password</h1>
        <CardDescription>Open the reset link from your email to reach this page.</CardDescription>
      </CardHeader>
      <CardContent>
        {done ? (
          <div className="grid gap-3">
            <p className="text-sm text-success">Password changed successfully.</p>
            <Link href="/login"><Button>Sign in</Button></Link>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                name="new-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                aria-describedby="pw-hint"
              />
              <p id="pw-hint" className="text-xs text-muted-foreground">
                At least 10 characters with upper, lower and a digit.
              </p>
            </div>
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
            <Button type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</Button>
            {error && (
              <Link href="/forgot-password" className="text-center text-sm text-primary hover:underline">
                Request a new reset link
              </Link>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
