"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/client/api";
import { fmtDateTime, fmtINR } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { parseJournalEntries, upsertJournalEntry, type PaperJournalEntry } from "@/lib/journal/storage";

interface UserResponse {
  user: { id: string };
}

interface PortfolioResponse {
  recentFills: {
    id: string;
    symbol: string;
    side: "BUY" | "SELL";
    mode: string;
    qty: number;
    price: number;
    at: string;
  }[];
}

type JournalFill = PortfolioResponse["recentFills"][number];

export default function PaperJournalPage() {
  const userQuery = useQuery({
    queryKey: ["me"],
    queryFn: () => api<UserResponse>("/api/auth/me"),
    retry: false,
  });
  const portfolioQuery = useQuery({
    queryKey: ["portfolio"],
    queryFn: () => api<PortfolioResponse>("/api/portfolio"),
  });
  const storageKey = userQuery.data?.user.id
    ? `trademind.paper-journal.v1:${userQuery.data.user.id}`
    : null;

  const [entries, setEntries] = useState<PaperJournalEntry[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [storageError, setStorageError] = useState("");
  const [selectedFill, setSelectedFill] = useState<JournalFill | null>(null);
  const [thesis, setThesis] = useState("");
  const [tags, setTags] = useState("");
  const [review, setReview] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!storageKey) return;
    setLoadedKey(null);
    setStorageError("");
    try {
      setEntries(parseJournalEntries(window.localStorage.getItem(storageKey)));
    } catch (cause) {
      setEntries([]);
      setStorageError(cause instanceof Error ? cause.message : "Saved journal data could not be read.");
    }
    setLoadedKey(storageKey);
  }, [storageKey]);

  const visibleEntries = loadedKey === storageKey ? entries : [];
  const paperFills = useMemo(
    () => (portfolioQuery.data?.recentFills ?? []).filter((fill) => fill.mode === "PAPER"),
    [portfolioQuery.data?.recentFills]
  );

  const openEditor = (fill: JournalFill | PaperJournalEntry) => {
    const saved = visibleEntries.find((entry) => entry.fillId === ("id" in fill ? fill.id : fill.fillId));
    const source = saved ?? fill;
    setSelectedFill("id" in source
      ? source
      : {
          id: source.fillId,
          symbol: source.symbol,
          side: source.side,
          mode: "PAPER",
          qty: source.quantity,
          price: source.price,
          at: source.at,
        });
    setThesis(saved?.thesis ?? "");
    setTags(saved?.tags.join(", ") ?? "");
    setReview(saved?.review ?? "");
    setSaveError("");
  };

  const saveEntry = () => {
    if (!selectedFill || !storageKey || loadedKey !== storageKey || storageError) return;
    const parsedTags = tags.split(",").map((tag) => tag.trim()).filter(Boolean);
    if (thesis.trim().length > 2_000 || review.trim().length > 2_000) {
      setSaveError("Thesis and review must each be 2,000 characters or fewer.");
      return;
    }
    if (parsedTags.length > 10 || parsedTags.some((tag) => tag.length > 30)) {
      setSaveError("Use at most 10 tags, each 30 characters or fewer.");
      return;
    }
    if (!thesis.trim() && !review.trim() && parsedTags.length === 0) {
      setSaveError("Add a thesis, tag or review before saving.");
      return;
    }

    const next = upsertJournalEntry(entries, {
      fillId: selectedFill.id,
      symbol: selectedFill.symbol,
      side: selectedFill.side,
      quantity: selectedFill.qty,
      price: selectedFill.price,
      at: selectedFill.at,
      thesis: thesis.trim(),
      tags: parsedTags,
      review: review.trim(),
      updatedAt: new Date().toISOString(),
    });

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setEntries(next);
      setSelectedFill(null);
      setSaveError("");
    } catch (cause) {
      setSaveError(cause instanceof Error ? `Could not save journal locally: ${cause.message}` : "Could not save journal locally.");
    }
  };

  if (userQuery.isLoading || portfolioQuery.isLoading || (storageKey && loadedKey !== storageKey)) {
    return <Skeleton className="h-[520px] w-full" />;
  }
  if (userQuery.error || portfolioQuery.error) {
    return (
      <ErrorState
        title="Paper fills couldn’t load"
        description="Your local journal notes are unchanged. Retry to refresh the paper fills."
        action={<Button variant="outline" onClick={() => { void userQuery.refetch(); void portfolioQuery.refetch(); }}>Retry</Button>}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold">Paper-trade journal</h1>
          <p className="text-sm text-muted-foreground">Record a thesis and review beside confirmed paper fills.</p>
        </div>
        <Badge variant="secondary" className="ml-auto">This browser only</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent paper fills</CardTitle>
          <CardDescription>
            Fills come from your existing paper portfolio. Notes are stored in this browser, not sent to the database, and do not sync to other devices.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {storageError && <p role="alert" className="text-sm text-danger">Journal storage error: {storageError} Saving is disabled to protect existing browser data.</p>}
          {paperFills.length === 0 ? (
            <EmptyState title="No paper fills yet" description="Confirmed paper fills will appear here so you can record a thesis and review." />
          ) : (
            <ul className="divide-y divide-border">
              {paperFills.map((fill) => {
                const saved = visibleEntries.find((entry) => entry.fillId === fill.id);
                return (
                  <li key={fill.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{fill.side} {fill.qty} {fill.symbol} · {fmtINR(fill.price, true)}</p>
                      <p className="text-xs text-muted-foreground">{fmtDateTime(fill.at)}{saved ? ` · ${saved.tags.length ? saved.tags.join(", ") : "Journaled"}` : ""}</p>
                    </div>
                    <Button variant="outline" size="sm" disabled={Boolean(storageError)} onClick={() => openEditor(fill)}>
                      {saved ? "Edit note" : "Add note"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {selectedFill && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{selectedFill.side} {selectedFill.qty} {selectedFill.symbol}</CardTitle>
            <CardDescription>Paper fill at {fmtINR(selectedFill.price, true)} · {fmtDateTime(selectedFill.at)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="journal-thesis">Pre-trade thesis / plan</Label>
              <Textarea id="journal-thesis" name="thesis" autoComplete="off" maxLength={2000} value={thesis} onChange={(event) => setThesis(event.target.value)} placeholder="What conditions supported this paper trade? What would invalidate the idea?" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="journal-tags">Tags (comma-separated, up to 10)</Label>
              <Input id="journal-tags" name="tags" autoComplete="off" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="setup, risk, review" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="journal-review">Post-trade review</Label>
              <Textarea id="journal-review" name="review" autoComplete="off" maxLength={2000} value={review} onChange={(event) => setReview(event.target.value)} placeholder="What happened versus the plan? What would you change in the process?" />
            </div>
            {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
            <div className="flex gap-2">
              <Button onClick={saveEntry} disabled={Boolean(storageError)}>Save journal note</Button>
              <Button variant="ghost" onClick={() => setSelectedFill(null)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Saved journal notes ({visibleEntries.length})</CardTitle></CardHeader>
        <CardContent>
          {visibleEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">Your saved notes will appear here.</p>
          ) : (
            <ul className="space-y-3">
              {visibleEntries.map((entry) => (
                <li key={entry.fillId} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{entry.side} {entry.quantity} {entry.symbol} · {fmtINR(entry.price, true)}</p>
                      <p className="text-xs text-muted-foreground">Fill {fmtDateTime(entry.at)} · Updated {fmtDateTime(entry.updatedAt)}</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => openEditor(entry)}>Edit</Button>
                  </div>
                  {entry.tags.length > 0 && <p className="mt-2 text-xs text-primary">{entry.tags.join(" · ")}</p>}
                  {entry.thesis && <p className="mt-2 whitespace-pre-wrap text-sm">{entry.thesis}</p>}
                  {entry.review && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground"><b>Review:</b> {entry.review}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
