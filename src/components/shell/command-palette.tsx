"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "cmdk";
import { Search, TrendingUp } from "lucide-react";
import { api } from "@/lib/client/api";
import type { InstrumentInfo } from "@/lib/market/types";

/**
 * Global command palette (Ctrl/Cmd+K): jump to pages and search instruments.
 * Opens from the keyboard or from the header search button.
 */
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("tm:open-command", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("tm:open-command", onOpen);
    };
  }, []);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["instruments", "palette"],
    queryFn: () => api<{ instruments: InstrumentInfo[] }>("/api/instruments?limit=200"),
    enabled: open,
  });

  const pages = useMemo(
    () => [
      ["Dashboard", "/dashboard"],
      ["Markets explorer", "/markets"],
      ["Strategy lab", "/lab"],
      ["Backtests", "/backtests"],
      ["Portfolio", "/portfolio"],
      ["Risk calculator", "/risk-calculator"],
      ["Technical screener", "/screener"],
      ["Paper journal", "/journal"],
      ["Alerts", "/alerts"],
      ["Audit log", "/audit"],
      ["Broker connection", "/broker"],
      ["Settings", "/settings"],
      ["Support", "/support"],
      ["System status", "/status"],
    ],
    []
  );

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      className="overflow-hidden rounded-2xl border border-border/80 bg-card p-0 shadow-pop"
    >
      <div className="flex items-center gap-2.5 border-b border-border/70 px-4">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <CommandInput aria-label="Search instruments and pages" placeholder="Search instruments or pages…" className="h-12" />
      </div>
      <CommandList className="max-h-[360px]">
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup heading="Pages">
          {pages.map(([label, href]) => (
            <CommandItem key={href} onSelect={() => go(href)}>
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
        {data?.instruments && (
          <CommandGroup heading="Instruments">
            {data.instruments.slice(0, 40).map((i) => (
              <CommandItem key={i.symbol} onSelect={() => go(`/markets/${encodeURIComponent(i.symbol)}`)}>
                <TrendingUp className="h-3.5 w-3.5 text-primary" />
                <span className="font-semibold">{i.symbol}</span>
                <span className="truncate text-muted-foreground">· {i.name}</span>
                <span className="ml-auto shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground">{i.exchange}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      {isLoading && <p role="status" className="border-t border-border px-4 py-3 text-sm text-muted-foreground">Loading instruments…</p>}
      {isError && (
        <div role="alert" className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
          <span className="text-muted-foreground">Instrument search is unavailable.</span>
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => refetch()}>Retry</button>
        </div>
      )}
    </CommandDialog>
  );
}
