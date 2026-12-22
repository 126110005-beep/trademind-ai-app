"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { InstrumentView } from "@/components/shell/instrument-view";

/** Dedicated trade page: instrument view + order ticket focus. */
function TradeInner() {
  const params = useSearchParams();
  const [symbol, setSymbol] = useState(params.get("symbol")?.toUpperCase() ?? "");
  const [committed, setCommitted] = useState(params.get("symbol")?.toUpperCase() ?? "");

  useEffect(() => {
    if (params.get("symbol")) {
      const s = (params.get("symbol") as string).toUpperCase();
      setSymbol(s);
      setCommitted(s);
    }
  }, [params]);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Order ticket</h1>
      <div className="flex max-w-md gap-2">
        <input
          name="symbol"
          value={symbol}
          onChange={(e) => setSymbol(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === "Enter" && setCommitted(symbol.trim())}
          placeholder="Enter symbol, e.g. TCS"
          autoComplete="off"
          className="h-11 flex-1 rounded-md border border-input bg-transparent px-3 text-sm"
          aria-label="Instrument symbol"
        />
        <button
          type="button"
          className="min-h-11 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          onClick={() => setCommitted(symbol.trim())}
        >
          Load
        </button>
      </div>
      {committed ? (
        <InstrumentView symbol={committed} />
      ) : (
        <p className="text-sm text-muted-foreground">Enter a symbol to load its chart and place a paper order.</p>
      )}
    </div>
  );
}

export default function TradePage() {
  return (
    <Suspense>
      <TradeInner />
    </Suspense>
  );
}
