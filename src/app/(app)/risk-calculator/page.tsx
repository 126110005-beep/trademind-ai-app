"use client";

import { useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { fmtINR } from "@/lib/utils";
import { calculatePositionSize } from "@/lib/risk/position-size";

export default function RiskCalculatorPage() {
  const [accountSize, setAccountSize] = useState("");
  const [riskPct, setRiskPct] = useState("");
  const [entryPrice, setEntryPrice] = useState("");
  const [stopPrice, setStopPrice] = useState("");

  const result = useMemo(() => {
    const values = [accountSize, riskPct, entryPrice, stopPrice];
    if (values.some((value) => value.trim() === "")) return null;
    return calculatePositionSize(
      Number(accountSize),
      Number(riskPct),
      Number(entryPrice),
      Number(stopPrice)
    );
  }, [accountSize, riskPct, entryPrice, stopPrice]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Calculator className="h-5 w-5" aria-hidden />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Position-size calculator</h1>
          <p className="text-sm text-muted-foreground">A cash-only, long-position risk calculation from your inputs.</p>
        </div>
        <Badge variant="secondary" className="ml-auto">Paper research</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Set your assumptions</CardTitle>
          <CardDescription>No market price is fetched or pre-filled.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="risk-account">Account size (₹)</Label>
              <Input id="risk-account" name="account-size" autoComplete="off" type="number" min="0" step="any" inputMode="decimal" value={accountSize} onChange={(event) => setAccountSize(event.target.value)} placeholder="e.g. 100000" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="risk-percent">Risk budget per trade (%)</Label>
              <Input id="risk-percent" name="risk-percent" autoComplete="off" type="number" min="0" max="100" step="any" inputMode="decimal" value={riskPct} onChange={(event) => setRiskPct(event.target.value)} placeholder="e.g. 1" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="risk-entry">Entry price (₹)</Label>
              <Input id="risk-entry" name="entry-price" autoComplete="off" type="number" min="0" step="any" inputMode="decimal" value={entryPrice} onChange={(event) => setEntryPrice(event.target.value)} placeholder="e.g. 100" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="risk-stop">Stop price (₹)</Label>
              <Input id="risk-stop" name="stop-price" autoComplete="off" type="number" min="0" step="any" inputMode="decimal" value={stopPrice} onChange={(event) => setStopPrice(event.target.value)} placeholder="e.g. 95" />
            </div>
          </div>
        </CardContent>
      </Card>

      {result && (
        result.ok ? (
          <Card aria-live="polite">
            <CardHeader>
              <CardTitle className="text-base">Calculated quantity: {result.quantity.toLocaleString("en-IN")} shares</CardTitle>
              <CardDescription>{result.capitalLimited ? "Quantity is capped by the account value." : "Quantity is capped by the selected risk budget."}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              <Metric label="Risk budget" value={fmtINR(result.riskBudget, true)} />
              <Metric label="Loss at stop*" value={fmtINR(result.riskAtStop, true)} />
              <Metric label="Cash used" value={fmtINR(result.notional, true)} />
            </CardContent>
          </Card>
        ) : (
          <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
            {result.error}
          </p>
        )
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">
        *Estimate excludes brokerage, taxes, slippage, gaps, liquidity and other costs. This calculator is educational arithmetic, not investment advice or a recommendation to trade. A stop price does not guarantee an execution price.
      </p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-secondary/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular">{value}</p>
    </div>
  );
}
