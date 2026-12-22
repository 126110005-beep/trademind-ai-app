import type { Candle } from "@/lib/engine/types";
import { getCandles, getInstruments, getQuotes } from "./data";
import type {
  BrokerAdapter,
  InstrumentInfo,
  PlaceOrderRequest,
  PlaceOrderResult,
  Quote,
  RemoteHolding,
  RemoteOrder,
  RemoteOrderStatus,
  RemotePosition,
} from "./types";

/**
 * MockBroker — the PAPER trading adapter.
 *
 * Executes against the current market price feed (real NSE quotes by default)
 * with the same order semantics as a real broker (accept / reject / fill /
 * cancel) so the whole order pipeline, state machine and audit trail work with
 * zero credentials. Orders it produces are ALWAYS labelled PAPER downstream.
 */

const SLIPPAGE_PCT = 0.05; // paper-market impact

export class MockBroker implements BrokerAdapter {
  readonly id = "MOCK";
  readonly name = "Paper Broker (Demo)";
  readonly mode = "PAPER" as const;
  readonly dataSource = "YAHOO_LIVE" as const;

  async instruments(): Promise<InstrumentInfo[]> {
    return getInstruments(undefined, 200);
  }

  async quote(symbols: string[]): Promise<Quote[]> {
    return getQuotes(symbols);
  }

  async candles(symbol: string, opts?: { limit?: number }): Promise<Candle[]> {
    const { candles } = await getCandles(symbol, { limit: opts?.limit });
    return candles;
  }

  async placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const quotes = await getQuotes([req.symbol]);
    const q = quotes[0];
    if (!q) {
      return { brokerOrderId: null, status: "REJECTED", message: `Unknown instrument ${req.symbol}` };
    }
    if (req.orderType === "MARKET") {
      const slip = req.side === "BUY" ? 1 + SLIPPAGE_PCT / 100 : 1 - SLIPPAGE_PCT / 100;
      const fillPrice = Math.round(q.lastPrice * slip * 20) / 20;
      return {
        brokerOrderId: `MOCK-${Date.now().toString(36).toUpperCase()}`,
        status: "COMPLETE",
        message: "Filled (paper execution at the current market price)",
        filled: true,
        avgFillPrice: fillPrice,
        filledQty: req.quantity,
      };
    }
    // LIMIT orders rest in the paper book until the price check fills them.
    if (!req.limitPrice || req.limitPrice <= 0) {
      return { brokerOrderId: null, status: "REJECTED", message: "Invalid limit price" };
    }
    return {
      brokerOrderId: `MOCK-${Date.now().toString(36).toUpperCase()}`,
      status: "OPEN",
      message: "Accepted — resting in paper order book",
    };
  }

  async cancelOrder(brokerOrderId: string): Promise<{ ok: boolean; message: string }> {
    void brokerOrderId;
    return { ok: true, message: "Cancelled in paper order book" };
  }

  async getOrder(brokerOrderId: string): Promise<RemoteOrder | null> {
    // Paper book state lives in our DB; the orders service reconciles with it.
    void brokerOrderId;
    return null;
  }

  async getOrderBook(): Promise<RemoteOrder[]> {
    return []; // paper book state lives in our DB; nothing to adopt
  }

  async getPositions(): Promise<RemotePosition[]> {
    return []; // positions are derived from our own paper ledger
  }

  async getHoldings(): Promise<RemoteHolding[]> {
    return [];
  }

  async getFunds(): Promise<{ available: number; used: number }> {
    return { available: 0, used: 0 }; // paper cash lives in PortfolioAccount
  }
}

/**
 * Decides whether a resting paper LIMIT order would fill at the current quote.
 * Returns null when it would not fill yet.
 */
export function paperLimitFillPrice(
  order: { side: "BUY" | "SELL"; limitPrice: number | null },
  lastPrice: number
): number | null {
  if (!order.limitPrice) return null;
  if (order.side === "BUY" && lastPrice <= order.limitPrice) {
    return Math.min(lastPrice, order.limitPrice);
  }
  if (order.side === "SELL" && lastPrice >= order.limitPrice) {
    return Math.max(lastPrice, order.limitPrice);
  }
  return null;
}

export function mapRemoteStatus(s: RemoteOrderStatus): string {
  return s;
}
