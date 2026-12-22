"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export default function DemoInboxPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState("");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["demo-inbox", submitted],
    queryFn: () => api<{ demo: boolean; items: { purpose: string; createdAt: string; expiresAt: string; note: string }[] }>(`/api/demo-inbox?email=${encodeURIComponent(submitted)}`),
    enabled: submitted.length > 3,
  });

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <Badge variant="demo" className="mb-3"><Inbox className="h-3 w-3" aria-hidden /> Demo inbox — not real email</Badge>
      <h1 className="text-2xl font-bold">Demo email inbox</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Supabase Auth manages verification and password-reset emails. This page only shows metadata
        for your legacy local tokens; sign in to view it. Token values and links are never exposed.
        The page is disabled when DEMO_MODE=false.
      </p>
      <Card className="mt-6">
        <CardHeader><CardTitle className="text-base">Check legacy token status</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <Label htmlFor="di-email">Email address</Label>
          <div className="flex gap-2">
            <Input id="di-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button onClick={() => setSubmitted(email.trim().toLowerCase())}>Check status</Button>
          </div>
          {isLoading && <p className="text-sm text-muted-foreground">Checking…</p>}
          {isError && (
            <p className="text-sm text-danger" role="alert">
              Sign in before checking legacy token status. <Link href="/login" className="underline">Sign in</Link>
            </p>
          )}
          {data && submitted && (
            <ul className="space-y-2 text-sm">
              {data.items.length === 0 && <li className="text-muted-foreground">No legacy tokens for this address.</li>}
              {data.items.map((t, i) => (
                <li key={i} className="rounded-md border p-3">
                  <b>{t.purpose === "EMAIL_VERIFY" ? "Email verification" : "Password reset"}</b>
                  <span className="text-muted-foreground"> · expires {fmtDateTime(t.expiresAt)}</span>
                  <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
