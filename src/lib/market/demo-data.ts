import type { Candle } from "@/lib/engine/types";
import type { InstrumentInfo, Quote } from "./types";

/**
 * Deterministic demo market data. A seeded PRNG (mulberry32) keyed on the
 * symbol means every environment generates IDENTICAL history — tests are
 * stable and the label "DEMO_SIMULATED" is applied everywhere.
 *
 * Prices are NOT real market prices. The generator produces realistic-looking
 * OHLCV series (trend regimes, seasonal volatility, plausible volume) ending
 * near a per-symbol anchor price, and is never presented as broker data.
 */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function symbolSeed(symbol: string): number {
  let h = 2166136261;
  for (let i = 0; i < symbol.length; i++) {
    h ^= symbol.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface DemoInstrument {
  symbol: string;
  name: string;
  exchange: "NSE" | "BSE";
  sector: string;
  isIndex: boolean;
  anchorPrice: number;
}

/** Static universe: real NSE/BSE large- and mid-cap names + the three headline indices. */
export const DEMO_INSTRUMENTS: DemoInstrument[] = [
  { symbol: "NIFTY50", name: "NIFTY 50", exchange: "NSE", sector: "Index", isIndex: true, anchorPrice: 24200 },
  { symbol: "BANKNIFTY", name: "NIFTY BANK", exchange: "NSE", sector: "Index", isIndex: true, anchorPrice: 52100 },
  { symbol: "SENSEX", name: "BSE SENSEX", exchange: "BSE", sector: "Index", isIndex: true, anchorPrice: 79500 },
  { symbol: "RELIANCE", name: "Reliance Industries", exchange: "NSE", sector: "Energy", isIndex: false, anchorPrice: 1280 },
  { symbol: "TCS", name: "Tata Consultancy Services", exchange: "NSE", sector: "IT", isIndex: false, anchorPrice: 4150 },
  { symbol: "HDFCBANK", name: "HDFC Bank", exchange: "NSE", sector: "Banking", isIndex: false, anchorPrice: 1710 },
  { symbol: "INFY", name: "Infosys", exchange: "NSE", sector: "IT", isIndex: false, anchorPrice: 1850 },
  { symbol: "ICICIBANK", name: "ICICI Bank", exchange: "NSE", sector: "Banking", isIndex: false, anchorPrice: 1290 },
  { symbol: "ITC", name: "ITC", exchange: "NSE", sector: "FMCG", isIndex: false, anchorPrice: 490 },
  { symbol: "LT", name: "Larsen & Toubro", exchange: "NSE", sector: "Infrastructure", isIndex: false, anchorPrice: 3620 },
  { symbol: "SBIN", name: "State Bank of India", exchange: "NSE", sector: "Banking", isIndex: false, anchorPrice: 820 },
  { symbol: "BHARTIARTL", name: "Bharti Airtel", exchange: "NSE", sector: "Telecom", isIndex: false, anchorPrice: 1650 },
  { symbol: "HINDUNILVR", name: "Hindustan Unilever", exchange: "NSE", sector: "FMCG", isIndex: false, anchorPrice: 2750 },
  { symbol: "BAJFINANCE", name: "Bajaj Finance", exchange: "NSE", sector: "NBFC", isIndex: false, anchorPrice: 7100 },
  { symbol: "MARUTI", name: "Maruti Suzuki", exchange: "NSE", sector: "Auto", isIndex: false, anchorPrice: 11200 },
  { symbol: "TATAMOTORS", name: "Tata Motors", exchange: "NSE", sector: "Auto", isIndex: false, anchorPrice: 780 },
  { symbol: "TITAN", name: "Titan Company", exchange: "NSE", sector: "Consumer", isIndex: false, anchorPrice: 3450 },
  { symbol: "ASIANPAINT", name: "Asian Paints", exchange: "NSE", sector: "Paints", isIndex: false, anchorPrice: 2450 },
  { symbol: "SUNPHARMA", name: "Sun Pharmaceutical", exchange: "NSE", sector: "Pharma", isIndex: false, anchorPrice: 1780 },
  { symbol: "WIPRO", name: "Wipro", exchange: "NSE", sector: "IT", isIndex: false, anchorPrice: 310 },
  { symbol: "HCLTECH", name: "HCL Technologies", exchange: "NSE", sector: "IT", isIndex: false, anchorPrice: 1830 },
  { symbol: "ADANIENT", name: "Adani Enterprises", exchange: "NSE", sector: "Conglomerate", isIndex: false, anchorPrice: 2400 },
  { symbol: "TATASTEEL", name: "Tata Steel", exchange: "NSE", sector: "Metals", isIndex: false, anchorPrice: 145 },
  { symbol: "JSWSTEEL", name: "JSW Steel", exchange: "NSE", sector: "Metals", isIndex: false, anchorPrice: 1010 },
  { symbol: "POWERGRID", name: "Power Grid Corporation", exchange: "NSE", sector: "Power", isIndex: false, anchorPrice: 335 },
  { symbol: "NTPC", name: "NTPC", exchange: "NSE", sector: "Power", isIndex: false, anchorPrice: 365 },
  { symbol: "ONGC", name: "Oil & Natural Gas Corp", exchange: "NSE", sector: "Energy", isIndex: false, anchorPrice: 245 },
  { symbol: "COALINDIA", name: "Coal India", exchange: "NSE", sector: "Mining", isIndex: false, anchorPrice: 395 },
  { symbol: "ULTRACEMCO", name: "UltraTech Cement", exchange: "NSE", sector: "Cement", isIndex: false, anchorPrice: 11500 },
  { symbol: "GRASIM", name: "Grasim Industries", exchange: "NSE", sector: "Cement", isIndex: false, anchorPrice: 2520 },
  { symbol: "NESTLEIND", name: "Nestle India", exchange: "NSE", sector: "FMCG", isIndex: false, anchorPrice: 2280 },
  { symbol: "BAJAJFINSV", name: "Bajaj Finserv", exchange: "NSE", sector: "NBFC", isIndex: false, anchorPrice: 1650 },
  { symbol: "TECHM", name: "Tech Mahindra", exchange: "NSE", sector: "IT", isIndex: false, anchorPrice: 1620 },
  { symbol: "INDUSINDBK", name: "IndusInd Bank", exchange: "NSE", sector: "Banking", isIndex: false, anchorPrice: 990 },
  { symbol: "AXISBANK", name: "Axis Bank", exchange: "NSE", sector: "Banking", isIndex: false, anchorPrice: 1160 },
  { symbol: "KOTAKBANK", name: "Kotak Mahindra Bank", exchange: "NSE", sector: "Banking", isIndex: false, anchorPrice: 1770 },
  { symbol: "M&M", name: "Mahindra & Mahindra", exchange: "NSE", sector: "Auto", isIndex: false, anchorPrice: 3010 },
  { symbol: "BAJAJ-AUTO", name: "Bajaj Auto", exchange: "NSE", sector: "Auto", isIndex: false, anchorPrice: 8900 },
  { symbol: "HEROMOTOCO", name: "Hero MotoCorp", exchange: "NSE", sector: "Auto", isIndex: false, anchorPrice: 4350 },
  { symbol: "EICHERMOT", name: "Eicher Motors", exchange: "NSE", sector: "Auto", isIndex: false, anchorPrice: 5480 },
  { symbol: "CIPLA", name: "Cipla", exchange: "NSE", sector: "Pharma", isIndex: false, anchorPrice: 1520 },
  { symbol: "DRREDDY", name: "Dr Reddy's Laboratories", exchange: "NSE", sector: "Pharma", isIndex: false, anchorPrice: 1260 },
  { symbol: "DIVISLAB", name: "Divi's Laboratories", exchange: "NSE", sector: "Pharma", isIndex: false, anchorPrice: 5900 },
  { symbol: "APOLLOHOSP", name: "Apollo Hospitals", exchange: "NSE", sector: "Healthcare", isIndex: false, anchorPrice: 7010 },
  { symbol: "BRITANNIA", name: "Britannia Industries", exchange: "NSE", sector: "FMCG", isIndex: false, anchorPrice: 5100 },
  { symbol: "TATACONSUM", name: "Tata Consumer Products", exchange: "NSE", sector: "FMCG", isIndex: false, anchorPrice: 940 },
  { symbol: "HINDALCO", name: "Hindalco Industries", exchange: "NSE", sector: "Metals", isIndex: false, anchorPrice: 680 },
  { symbol: "VEDL", name: "Vedanta", exchange: "NSE", sector: "Metals", isIndex: false, anchorPrice: 460 },
  { symbol: "DLF", name: "DLF", exchange: "NSE", sector: "Real Estate", isIndex: false, anchorPrice: 780 },
  { symbol: "ZOMATO", name: "Zomato", exchange: "NSE", sector: "Internet", isIndex: false, anchorPrice: 275 },
  { symbol: "PAYTM", name: "One97 Communications (Paytm)", exchange: "NSE", sector: "Internet", isIndex: false, anchorPrice: 910 },
  { symbol: "NYKAA", name: "FSN E-Commerce (Nykaa)", exchange: "NSE", sector: "Internet", isIndex: false, anchorPrice: 185 },
  { symbol: "IRCTC", name: "Indian Railway Catering", exchange: "NSE", sector: "Travel", isIndex: false, anchorPrice: 760 },
  { symbol: "HAL", name: "Hindustan Aeronautics", exchange: "NSE", sector: "Defence", isIndex: false, anchorPrice: 4350 },
  { symbol: "BEL", name: "Bharat Electronics", exchange: "NSE", sector: "Defence", isIndex: false, anchorPrice: 315 },
  { symbol: "SIEMENS", name: "Siemens India", exchange: "NSE", sector: "Capital Goods", isIndex: false, anchorPrice: 6100 },
  { symbol: "PIDILITIND", name: "Pidilite Industries", exchange: "NSE", sector: "Chemicals", isIndex: false, anchorPrice: 2950 },
  { symbol: "SRF", name: "SRF", exchange: "NSE", sector: "Chemicals", isIndex: false, anchorPrice: 2350 },
  { symbol: "LICI", name: "Life Insurance Corp", exchange: "NSE", sector: "Insurance", isIndex: false, anchorPrice: 940 },
  { symbol: "SBILIFE", name: "SBI Life Insurance", exchange: "NSE", sector: "Insurance", isIndex: false, anchorPrice: 1620 },
  { symbol: "HDFCLIFE", name: "HDFC Life Insurance", exchange: "NSE", sector: "Insurance", isIndex: false, anchorPrice: 745 },
];

export const DEMO_DAYS = 1050; // ~4.2 years of trading days

/**
 * Generates the full demo OHLCV series for one symbol (deterministic).
 */
export function generateDemoCandles(inst: DemoInstrument, days = DEMO_DAYS): Candle[] {
  const rnd = mulberry32(symbolSeed(inst.symbol));
  const annualVol = 0.16 + rnd() * 0.2; // 16%–36%
  const dailyVol = annualVol / Math.sqrt(252);
  // Walk BACKWARDS from the anchor so series end near a realistic price level.
  const closes: number[] = new Array(days);
  let price = inst.anchorPrice;
  let drift = (rnd() - 0.45) * 0.0008; // slight per-symbol drift
  let regimeLeft = 30 + Math.floor(rnd() * 120);
  const out: Candle[] = [];
  // Build dates first: last completed weekday <= today (IST)
  const dates: Date[] = [];
  const now = new Date();
  const istOffsetMin = 330;
  const nowIst = new Date(now.getTime() + (istOffsetMin + now.getTimezoneOffset()) * 60000);
  const cursor = new Date(Date.UTC(
    nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()
  ));
  while (dates.length < days) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) dates.unshift(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  closes[days - 1] = price;
  for (let i = days - 2; i >= 0; i--) {
    if (regimeLeft-- <= 0) {
      drift = (rnd() - 0.45) * 0.0016; // regime shift
      regimeLeft = 30 + Math.floor(rnd() * 120);
    }
    const shock = (rnd() + rnd() + rnd() - 1.5) * 2 * dailyVol; // fat-ish tails
    const prev = price;
    price = prev / (1 + drift + shock); // inverse walk from anchor
    if (price <= 1) price = prev * 0.98;
    closes[i] = price;
  }

  for (let i = 0; i < days; i++) {
    const close = closes[i];
    const prevClose = i > 0 ? closes[i - 1] : close;
    const dayVol = dailyVol * (0.6 + rnd() * 0.9);
    const open = prevClose * (1 + (rnd() - 0.5) * dayVol);
    const high = Math.max(open, close) * (1 + rnd() * dayVol * 0.8);
    const low = Math.min(open, close) * (1 - rnd() * dayVol * 0.8);
    const baseVol = inst.isIndex ? 0 : 200_000 + rnd() * 1_800_000;
    const volume = Math.round(baseVol * (1 + Math.abs(close / prevClose - 1) * 40));
    out.push({
      ts: dates[i].toISOString().slice(0, 10),
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
      volume,
    });
  }
  return out;
}

function round2(v: number): number {
  return Math.round(v * 20) / 20; // snap to 0.05 tick
}

/**
 * Simulated intraday "quote": last daily close adjusted by a smooth,
 * time-of-day drift in IST market hours. Deterministic per (symbol, minute).
 */
export function demoQuote(inst: DemoInstrument, lastClose: number, now = new Date()): Quote {
  const minuteOfDay = (() => {
    const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
    return ist.getUTCHours() * 60 + ist.getUTCMinutes();
  })();
  const rnd = mulberry32(symbolSeed(inst.symbol) ^ (minuteOfDay * 2654435761));
  const marketOpen = minuteOfDay >= 555 && minuteOfDay < 930; // 09:15–15:30 IST
  const progress = marketOpen ? (minuteOfDay - 555) / 375 : 1;
  const drift = (rnd() - 0.5) * 0.012;
  const bias = marketOpen ? Math.sin(progress * Math.PI) * ((rnd() - 0.45) * 0.008) : 0;
  const factor = 1 + drift + bias;
  const lastPrice = round2(lastClose * factor);
  const dayOpen = round2(lastClose * (1 + (rnd() - 0.5) * 0.006));
  const change = lastPrice - lastClose;
  return {
    symbol: inst.symbol,
    lastPrice,
    change: round2(change),
    changePct: lastClose > 0 ? (change / lastClose) * 100 : 0,
    dayHigh: round2(Math.max(dayOpen, lastPrice) * (1 + rnd() * 0.004)),
    dayLow: round2(Math.min(dayOpen, lastPrice) * (1 - rnd() * 0.004)),
    dayOpen,
    volume: Math.round((marketOpen ? 100_000 + rnd() * 900_000 : 50_000) * (inst.isIndex ? 0 : 1)),
    ts: now.toISOString(),
    source: "DEMO_SIMULATED",
  };
}

export function demoInstrumentBySymbol(symbol: string): DemoInstrument | undefined {
  return DEMO_INSTRUMENTS.find((d) => d.symbol === symbol);
}

export function demoInstrumentsInfo(): InstrumentInfo[] {
  return DEMO_INSTRUMENTS.map((d) => ({
    symbol: d.symbol,
    name: d.name,
    exchange: d.exchange,
    sector: d.sector,
    isIndex: d.isIndex,
    lotSize: 1,
    tickSize: 0.05,
    dataSource: "DEMO_SIMULATED" as const,
  }));
}
