import type { Candle } from "@/lib/engine/types";

/**
 * Data provenance labels. Every quote/candle/order response carries one, and
 * the UI renders it. Demo data must NEVER be mistaken for broker data.
 */
export type DataSource =
  | "DEMO_SIMULATED"
  | "YAHOO_LIVE"
  | "UPSTOX_LIVE"
  | "UPSTOX_DELAYED"
  | "UPSTOX_HISTORICAL";

export interface InstrumentInfo {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  isIndex: boolean;
  lotSize: number;
  tickSize: number;
  dataSource: DataSource;
}

export interface Quote {
  symbol: string;
  lastPrice: number;
  change: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  dayOpen: number;
  volume: number;
  ts: string;
  source: DataSource;
}

export interface PlaceOrderRequest {
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  orderType: "MARKET" | "LIMIT";
  product: "DELIVERY" | "INTRADAY";
  limitPrice?: number;
  /** Our order id. Live brokers store it, so an order whose submission outcome
   *  was unknown can be found again. */
  tag?: string;
}

export type RemoteOrderStatus =
  | "PENDING"
  | "OPEN"
  | "COMPLETE"
  | "CANCELLED"
  | "REJECTED";

export interface PlaceOrderResult {
  brokerOrderId: string | null;
  status: RemoteOrderStatus;
  message: string;
  /** True when the broker definitively confirmed a fill (never fabricated). */
  filled?: boolean;
  avgFillPrice?: number;
  filledQty?: number;
}

export interface RemoteOrder {
  brokerOrderId: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  status: RemoteOrderStatus;
  avgFillPrice?: number;
  /** Units filled so far (cumulative). */
  filledQty?: number;
  message?: string;
  tag?: string;
}

export interface RemotePosition {
  symbol: string;
  /** null for broker products this app does not place (cover, margin...). */
  product: "DELIVERY" | "INTRADAY" | null;
  quantity: number; // signed
  avgPrice: number;
  pnl: number;
  /** Realised P&L booked today. */
  realizedToday: number;
}

export interface RemoteHolding {
  symbol: string;
  quantity: number;
  /** Units already committed to sell orders. */
  usedQuantity: number;
  avgPrice: number;
  lastPrice: number;
  pnl: number;
}

export interface BrokerAdapter {
  readonly id: string;
  readonly name: string;
  /** PAPER adapters simulate; LIVE adapters talk to real brokers. */
  readonly mode: "PAPER" | "LIVE";
  readonly dataSource: DataSource;
  instruments(): Promise<InstrumentInfo[]>;
  quote(symbols: string[]): Promise<Quote[]>;
  candles(symbol: string, opts?: { limit?: number; from?: Date }): Promise<Candle[]>;
  placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult>;
  cancelOrder(brokerOrderId: string): Promise<{ ok: boolean; message: string }>;
  /** null when the broker returns no such order; throws when it cannot be asked. */
  getOrder(brokerOrderId: string): Promise<RemoteOrder | null>;
  /** Current broker order book — the reconciler uses it to adopt live orders
   *  whose submission outcome was unknown (no broker id returned). Throws when
   *  the book cannot be read: an empty list means "no orders". */
  getOrderBook(): Promise<RemoteOrder[]>;
  getPositions(): Promise<RemotePosition[]>;
  getHoldings(): Promise<RemoteHolding[]>;
  getFunds(): Promise<{ available: number; used: number }>;
}
