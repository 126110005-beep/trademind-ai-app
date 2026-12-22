"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { FlaskConical, GitCompareArrows, Share2 } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface RunItem {
  id: string;
  label: string;
  strategyId: string;
  createdAt: string;
  params: Record<string, number>;
  isPublic: boolean;
  publicSlug: string | null;
}

const MAX_COMPARE = 4;

export default function BacktestsPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["backtest-list"],
    queryFn: () => api<{ runs: RunItem[] }>("/api/backtests/list"),
  });
  const [selected, setSelected] = useState<string[]>([]);

  const toggle = (id: string) => {
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= MAX_COMPARE) return cur;
      return [...cur, id];
    });
  };

  const compareHref = `/backtests/compare?ids=${selected.join(",")}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Backtests</h1>
        <Badge variant="demo">Ranked with risk, not just returns</Badge>
        <div className="ml-auto flex items-center gap-2">
          {selected.length > 0 && (
            <span className="text-xs text-muted-foreground">{selected.length}/{MAX_COMPARE} selected</span>
          )}
          {selected.length >= 2 ? (
            <Link href={compareHref}>
              <Button size="sm" variant="outline"><GitCompareArrows className="h-4 w-4" aria-hidden /> Compare ({selected.length})</Button>
            </Link>
          ) : (
            <Button size="sm" variant="outline" disabled title="Select 2 to 4 runs to compare">
              <GitCompareArrows className="h-4 w-4" aria-hidden /> Compare
            </Button>
          )}
          <Link href="/lab"><Button size="sm"><FlaskConical className="h-4 w-4" aria-hidden /> New backtest</Button></Link>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : isError ? (
        <ErrorState title="Backtests couldn’t load" description="Your saved runs are unchanged. Retry to load them." action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} />
      ) : (data?.runs.length ?? 0) === 0 ? (
        <EmptyState
          title="No backtests yet"
          description="Head to the Strategy Lab, pick a transparent strategy or build your own, and run your first backtest."
          action={<Link href="/lab"><Button>Open Strategy Lab</Button></Link>}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <p className="border-b px-4 py-2 text-xs text-muted-foreground">
              Tick 2 to 4 runs to compare them side by side. Use the Share button inside a run to publish it.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8"><span className="sr-only">Select</span></TableHead>
                  <TableHead>Run</TableHead>
                  <TableHead>Strategy</TableHead>
                  <TableHead>Parameters</TableHead>
                  <TableHead>Ran at</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[hsl(var(--primary))]"
                        aria-label={`Select ${r.label} for comparison`}
                        checked={selected.includes(r.id)}
                        onChange={() => toggle(r.id)}
                      />
                    </TableCell>
                    <TableCell>
                      <Link href={`/backtests/${r.id}`} className="font-medium hover:text-primary">{r.label}</Link>
                      {r.isPublic && r.publicSlug && (
                        <Link href={`/strategies/${r.publicSlug}`} target="_blank" className="ml-2 inline-flex align-middle text-[10px] text-primary hover:underline">
                          <Share2 className="mr-1 h-3 w-3" aria-hidden /> Shared
                        </Link>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {r.strategyId === "custom" ? "custom rules" : r.strategyId.replace(/_/g, " ")}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {Object.entries(r.params).map(([k, v]) => `${k}=${v}`).join(" · ") || "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{fmtDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
