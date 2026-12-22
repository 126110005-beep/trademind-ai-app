"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { api } from "@/lib/client/api";
import { Badge, PnlBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { InstrumentInfo, Quote } from "@/lib/market/types";

export default function MarketsPage() {
  const [search, setSearch] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["instruments", search],
    queryFn: () => api<{ instruments: InstrumentInfo[] }>(`/api/instruments?q=${encodeURIComponent(search)}&limit=120`),
  });
  const symbols = useMemo(() => (data?.instruments ?? []).map((i) => i.symbol).join(","), [data]);
  const quotes = useQuery({
    queryKey: ["quotes", symbols],
    queryFn: () => api<{ quotes: Quote[] }>(`/api/quotes?symbols=${symbols}`),
    enabled: symbols.length > 0,
    refetchInterval: 30_000,
  });
  const qMap = useMemo(() => new Map((quotes.data?.quotes ?? []).map((q) => [q.symbol, q])), [quotes.data]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Market explorer</h1>
        <Badge variant="secondary">Real NSE data · Yahoo Finance · may be delayed</Badge>
      </div>
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          className="pl-9"
          name="instrument-search"
          autoComplete="off"
          placeholder="Search symbol or company…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search instruments"
        />
      </div>
      {isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : isError ? (
        <ErrorState title="Instruments couldn’t load" description="Check your connection and retry the market search." action={<Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>} />
      ) : (data?.instruments.length ?? 0) === 0 ? (
        <EmptyState title="No instruments found" description="Try another symbol or company name." />
      ) : (
        <div className="rounded-lg border bg-card">
          {quotes.isError && (
            <div className="border-b border-border p-3">
              <ErrorState title="Live quotes unavailable" description="Instrument details are still available; quote values will return when the market data source responds." action={<Button variant="outline" size="sm" onClick={() => quotes.refetch()}>Retry quotes</Button>} />
            </div>
          )}
          {quotes.isLoading && <p role="status" className="border-b border-border px-4 py-2 text-sm text-muted-foreground">Loading live quotes…</p>}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Sector</TableHead>
                <TableHead className="text-right">Last price</TableHead>
                <TableHead className="text-right">Day change</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.instruments ?? []).map((inst) => {
                const q = qMap.get(inst.symbol);
                return (
                  <TableRow key={inst.symbol}>
                    <TableCell className="font-medium">
                      <Link href={`/markets/${encodeURIComponent(inst.symbol)}`} className="hover:text-primary">
                        {inst.symbol}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{inst.name}</TableCell>
                    <TableCell className="text-muted-foreground">{inst.sector}</TableCell>
                    <TableCell className="text-right tabular">
                      {q ? q.lastPrice.toLocaleString("en-IN", { minimumFractionDigits: 2 }) : quotes.isLoading ? "Loading…" : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {q ? <PnlBadge value={q.changePct} /> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/markets/${encodeURIComponent(inst.symbol)}`} className="text-xs text-primary hover:underline">
                        Chart →
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Prices are real NSE quotes from Yahoo Finance (may be delayed). Day change is versus the previous close.</p>
    </div>
  );
}
