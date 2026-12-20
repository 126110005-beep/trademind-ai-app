"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "cmdk";
import { api } from "@/lib/client/api";
import type { InstrumentInfo } from "@/lib/market/types";

/**
 * Global command palette (Ctrl/Cmd+K): jump to pages and search instruments.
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
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { data } = useQuery({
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
    <CommandDialog open={open} onOpenChange={setOpen} className="rounded-lg border shadow-pop">
      <CommandInput placeholder="Search instruments or pages…" />
      <CommandList>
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
                <span className="font-medium">{i.symbol}</span>
                <span className="text-muted-foreground">· {i.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{i.exchange}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
