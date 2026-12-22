"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface AuditResp {
  entries: { id: string; category: string; action: string; target: string; detail: Record<string, unknown>; createdAt: string }[];
  note: string;
  nextCursor: string | null;
}

const CATEGORIES = ["ALL", "AUTH", "WATCHLIST", "STRATEGY", "BACKTEST", "ORDER", "RISK", "BROKER", "ACCOUNT", "ALERT"];

export default function AuditPage() {
  const [category, setCategory] = useState("ALL");
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["audit", category],
    queryFn: () => api<AuditResp>(`/api/audit?category=${category === "ALL" ? "" : category}`),
    refetchInterval: 15_000,
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Audit log</h1>
        <Badge variant="secondary"><Lock className="h-3 w-3" aria-hidden /> Append-only</Badge>
        <div className="ml-auto w-48">
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger aria-label="Filter by category"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{data?.note ?? "Every consent, strategy change, order, broker response, cancellation and risk trigger is recorded permanently. No secrets are ever written here."}</p>

      <Card>
        <CardHeader><CardTitle className="text-base">Entries (latest 100)</CardTitle></CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <Skeleton className="m-4 h-64" />
          ) : isError ? (
            <ErrorState title="Audit entries couldn’t load" description="Your audit history is unchanged. Retry to load it." action={<Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>} />
          ) : (data?.entries.length ?? 0) === 0 ? (
            <EmptyState title="No audit entries for this filter" description="Choose another category or return after an action is recorded." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.entries ?? []).map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fmtDateTime(e.createdAt)}</TableCell>
                    <TableCell><Badge variant="outline">{e.category}</Badge></TableCell>
                    <TableCell className="font-medium">{e.action}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{e.target || "—"}</TableCell>
                    <TableCell className="max-w-[360px] truncate text-xs text-muted-foreground">
                      {Object.keys(e.detail).length ? JSON.stringify(e.detail) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
