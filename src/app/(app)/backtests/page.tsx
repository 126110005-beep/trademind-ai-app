"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, Skeleton } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function BacktestsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["backtest-list"],
    queryFn: () => api<{ runs: { id: string; label: string; strategyId: string; createdAt: string; params: Record<string, number> }[] }>("/api/backtests/list"),
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">Backtests</h1>
        <Badge variant="demo">Ranked with risk, not just returns</Badge>
        <Link href="/lab" className="ml-auto"><Button size="sm"><FlaskConical className="h-4 w-4" aria-hidden /> New backtest</Button></Link>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (data?.runs.length ?? 0) === 0 ? (
        <EmptyState
          title="No backtests yet"
          description="Head to the Strategy Lab, pick a transparent strategy and run your first backtest."
          action={<Link href="/lab"><Button>Open Strategy Lab</Button></Link>}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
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
                      <Link href={`/backtests/${r.id}`} className="font-medium hover:text-primary">{r.label}</Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.strategyId.replace(/_/g, " ")}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {Object.entries(r.params).map(([k, v]) => `${k}=${v}`).join(" · ")}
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
