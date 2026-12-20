import type { ChargeBreakdown, FeeConfig } from "./types";
import { DEFAULT_FEE_CONFIG } from "./types";

/**
 * Indicative Indian equity transaction cost model (NSE).
 *
 * Rates reflect commonly published levels for retail discount brokers.
 * They are CONFIGURABLE inputs, not facts — exact rates differ by broker,
 * segment and change over time. The UI labels this as "indicative" and
 * tells users to verify with their broker's charge sheet.
 *
 * Components:
 *  - Brokerage: min(flat ₹/order, % of order value) per side
 *  - STT: delivery 0.10% buy+sell; intraday 0.025% sell only (default cfg)
 *  - Exchange transaction charge: 0.00297% per side (NSE, post-Jul-2024)
 *  - SEBI turnover fee: ₹10 per crore of turnover (0.0001%)
 *  - GST 18% on (brokerage + exchange fee + SEBI fee)
 *  - Stamp duty: buy side only — 0.015% delivery, 0.003% intraday
 */
export function computeCharges(
  price: number,
  qty: number,
  side: "BUY" | "SELL",
  config: FeeConfig
): ChargeBreakdown {
  const value = price * qty;
  const pct = config.brokerage.pctPerOrder / 100;
  const brokerage =
    value <= config.brokerage.useFlatBelowValue
      ? Math.min(config.brokerage.flatPerOrder, value * pct)
      : value * pct;

  const sttPct = config.product === "DELIVERY"
    ? (side === "BUY" ? config.stt.deliveryBuy : config.stt.deliverySell)
    : (side === "SELL" ? config.stt.intradaySell : 0);
  const stt = value * (sttPct / 100);

  const exchangeFee = value * (config.exchangeFeePct / 100);
  const sebiFee = value * (config.sebiFeePerCrore / 1e7);

  const gst = (brokerage + exchangeFee + sebiFee) * (config.gstPct / 100);

  const stampPct = side === "BUY"
    ? (config.product === "DELIVERY" ? config.stampDutyPct : config.stampDutyPct / 5)
    : 0;
  const stampDuty = value * (stampPct / 100);

  const total = brokerage + stt + exchangeFee + sebiFee + gst + stampDuty;
  return { brokerage, stt, exchangeFee, sebiFee, gst, stampDuty, total };
}

export function estimateOrderCharges(
  price: number,
  qty: number,
  side: "BUY" | "SELL",
  product: "DELIVERY" | "INTRADAY"
): ChargeBreakdown {
  const cfg: FeeConfig = {
    ...DEFAULT_FEE_CONFIG,
    product,
  };
  return computeCharges(price, qty, side, cfg);
}
