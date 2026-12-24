"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { api, ApiClientError } from "@/lib/client/api";
import { MAX_ORDER_QUANTITY, OrderKey, parseOrderQuantity } from "@/lib/client/order-draft";
import { fmtINR } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";

interface EstimateResp {
  refPrice: number;
  estimatedValue: number;
  charges: { brokerage: number; stt: number; exchangeFee: number; sebiFee: number; gst: number; stampDuty: number; total: number };
  totalCost: number;
  availableCash: number;
  positionQty: number;
  warnings: string[];
}

/**
 * Order ticket: preview → explicit confirmation → submission.
 * Places paper orders only. Live orders are gated server-side (platform flag,
 * kill switch, per-order confirmation) and are not offered in this dialog.
 */
export function OrderTicketDialog({
  open,
  onOpenChange,
  symbol,
  defaultPrice,
  onPlaced,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  symbol: string;
  defaultPrice?: number;
  onPlaced?: () => void;
}) {
  const qc = useQueryClient();
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [quantity, setQuantity] = useState("10");
  const [orderType, setOrderType] = useState<"MARKET" | "LIMIT">("MARKET");
  const [product, setProduct] = useState<"DELIVERY" | "INTRADAY">("DELIVERY");
  const [limitPrice, setLimitPrice] = useState(defaultPrice ? String(defaultPrice) : "");
  const [confirmed, setConfirmed] = useState(false);
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [placed, setPlaced] = useState<{ status: string; message?: string } | null>(null);

  const orderKey = useRef(new OrderKey());

  const qty = parseOrderQuantity(quantity);
  const limit = orderType === "LIMIT" ? parseFloat(limitPrice) || undefined : undefined;
  const ready = qty !== null && (orderType === "MARKET" || (limit !== undefined && limit > 0));

  const estimate = useQuery({
    queryKey: ["estimate", symbol, side, qty, orderType, product, limit],
    queryFn: () =>
      api<EstimateResp>("/api/orders/estimate", {
        method: "POST",
        body: { symbol, side, quantity: qty, orderType, product, limitPrice: limit },
      }),
    enabled: open && ready,
  });

  const place = useMutation({
    mutationFn: async (mode: "PAPER" | "LIVE") => {
      const body = { symbol, side, quantity: qty, orderType, product, limitPrice: limit, confirm: true, mode };
      return api<{ order: { id: string; status: string; brokerMessage?: string } }>("/api/orders", {
        method: "POST",
        headers: { "Idempotency-Key": orderKey.current.forOrder(body) },
        body,
      });
    },
    onSuccess: (res) => {
      orderKey.current.succeeded();
      setPlaced({ status: res.order.status, message: res.order.brokerMessage });
      toast.success(`Paper order ${res.order.status.toLowerCase()} — ID ${res.order.id.slice(0, 8)}…`);
      setConfirmed(false);
      onPlaced?.();
      qc.invalidateQueries({ queryKey: ["portfolio"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (e) => {
      orderKey.current.failed(e);
      const msg =
        e instanceof ApiClientError
          ? e.payload.message
          : "No answer from the server, so this order may already be placed. Press the button again to check. It will not be placed twice.";
      const checks = e instanceof ApiClientError ? e.payload.checks : undefined;
      toast.error(msg, {
        description: checks?.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}: ${c.detail}`).join("\n"),
        duration: 8000,
      });
    },
  });

  const est = estimate.data;
  const estBusy = estimate.isLoading;
  const estCharges = useMemo(
    () =>
      est
        ? [
            ["Brokerage", est.charges.brokerage],
            ["STT", est.charges.stt],
            ["Exchange fee", est.charges.exchangeFee],
            ["SEBI fee", est.charges.sebiFee],
            ["GST (18%)", est.charges.gst],
            ["Stamp duty", est.charges.stampDuty],
          ] as [string, number][]
        : [],
    [est]
  );

  const reset = () => {
    setPlaced(null);
    setStep("edit");
    setConfirmed(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Order ticket — {symbol}</DialogTitle>
          <DialogDescription>
            <Badge variant="secondary">Paper mode · real market prices</Badge>{" "}
            Live orders are disabled platform-wide unless explicitly enabled.
          </DialogDescription>
        </DialogHeader>

        {placed ? (
          <div className="grid gap-3 py-2">
            <p className="text-sm">
              Order submitted: <b>{placed.status}</b>
              {placed.message ? ` — ${placed.message}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Status reflects the (simulated) broker response only — never assumed. See the Orders &
              portfolio page for live status and the audit log for the trail.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset}>Place another</Button>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </div>
          </div>
        ) : step === "edit" ? (
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid content-start gap-1.5">
                <Label htmlFor="ot-side">Side</Label>
                <Select value={side} onValueChange={(v) => setSide(v as "BUY" | "SELL")}>
                  <SelectTrigger id="ot-side"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BUY">Buy</SelectItem>
                    <SelectItem value="SELL">Sell</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ot-qty">Quantity</Label>
                <Input id="ot-qty" name="quantity" type="number" min={1} max={MAX_ORDER_QUANTITY} step={1} autoComplete="off" value={quantity} aria-invalid={qty === null} aria-describedby={qty === null ? "ot-qty-error" : undefined} onChange={(e) => setQuantity(e.target.value)} />
                {qty === null && (
                  <p id="ot-qty-error" className="text-xs text-danger">Enter a whole number from 1 to {MAX_ORDER_QUANTITY.toLocaleString("en-IN")}.</p>
                )}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ot-type">Order type</Label>
                <Select value={orderType} onValueChange={(v) => setOrderType(v as "MARKET" | "LIMIT")}>
                  <SelectTrigger id="ot-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MARKET">Market</SelectItem>
                    <SelectItem value="LIMIT">Limit</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ot-product">Product</Label>
                <Select value={product} onValueChange={(v) => setProduct(v as "DELIVERY" | "INTRADAY")}>
                  <SelectTrigger id="ot-product"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DELIVERY">Delivery (CNC)</SelectItem>
                    <SelectItem value="INTRADAY">Intraday (MIS)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {orderType === "LIMIT" && (
                <div className="grid gap-1.5 col-span-2">
                  <Label htmlFor="ot-limit">Limit price (₹)</Label>
                  <Input id="ot-limit" name="limit-price" type="number" step="0.05" min={0.05} autoComplete="off" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} />
                </div>
              )}
            </div>

            {estBusy ? (
              <Skeleton className="h-32 w-full" />
            ) : estimate.isError ? (
              <ErrorState title="Order estimate unavailable" description="You can retry or continue with the paper order without seeing its estimated charges." action={<Button variant="outline" size="sm" onClick={() => estimate.refetch()}>Retry estimate</Button>} />
            ) : est ? (
              <div className="rounded-md border bg-secondary/40 p-3 text-sm">
                <div className="flex justify-between"><span>Ref price</span><b className="tabular">{fmtINR(est.refPrice, true)}</b></div>
                <div className="flex justify-between"><span>Estimated value</span><b className="tabular">{fmtINR(est.estimatedValue)}</b></div>
                {estCharges.map(([label, v]) => (
                  <div key={label} className="flex justify-between text-muted-foreground"><span>{label}</span><span className="tabular">{fmtINR(v, true)}</span></div>
                ))}
                <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
                  <span>{side === "BUY" ? "Total cost" : "Net proceeds"}</span>
                  <span className="tabular">{fmtINR(est.totalCost)}</span>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Indicative charges at standard discount-broker rates — verify with your broker. Cash
                  available (paper): {fmtINR(est.availableCash)}. Position held: {est.positionQty}.
                </p>
              </div>
            ) : (
              <EmptyState title="No estimate available" description="Check the order details and try again." />
            )}

            {est?.warnings.map((w) => (
              <p key={w} className="flex gap-2 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />{w}</p>
            ))}

            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input name="confirm-paper-order" type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>{est ? "I have reviewed the estimated value, charges and risk warnings" : "I understand the estimate is unavailable"} and confirm I want to place this <b>{side}</b> order in <b>paper mode</b>.</span>
            </label>

            <div className="flex gap-2">
              <Button className="flex-1" disabled={!confirmed || estBusy || !ready || place.isPending} onClick={() => place.mutate("PAPER")}>
                {place.isPending ? "Submitting…" : "Confirm & place paper order"}
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
