"use client";

import { useEffect, useRef } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  ColorType,
} from "lightweight-charts";
import { bollinger, ema, macd as macdCalc, rsi, sma } from "@/lib/engine/indicators";

export interface OverlayToggles {
  sma: boolean;
  ema: boolean;
  bollinger: boolean;
  rsi: boolean;
  macd: boolean;
}

export interface ChartMarker {
  time: string;
  position: "aboveBar" | "belowBar";
  color: string;
  shape: "arrowUp" | "arrowDown";
  text: string;
}

interface PriceChartProps {
  candles: { ts: string; open: number; high: number; low: number; close: number; volume: number }[];
  overlays?: OverlayToggles;
  markers?: ChartMarker[];
  height?: number;
}

function hexVar(name: string): string {
  if (typeof window === "undefined") return "#888";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

/**
 * Candlestick chart with volume + SMA/EMA/Bollinger overlays and a separate
 * RSI/MACD pane row. Built on TradingView Lightweight Charts v5.
 */
export function PriceChart({ candles, overlays, markers, height = 420 }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const overlayRefs = useRef<ISeriesApi<"Line">[]>([]);
  const indicatorRefs = useRef<(ISeriesApi<"Line"> | ISeriesApi<"Histogram">)[]>([]);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      height,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: `hsl(${hexVar("--muted-foreground")})`,
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: `hsl(${hexVar("--border")})` },
      },
      rightPriceScale: { borderColor: `hsl(${hexVar("--border")})` },
      timeScale: { borderColor: `hsl(${hexVar("--border")})`, timeVisible: false },
      crosshair: { mode: 0 },
      autoSize: true,
    });
    chartRef.current = chart;
    mainRef.current = chart.addSeries(CandlestickSeries, {
      upColor: `hsl(${hexVar("--up")})`,
      downColor: `hsl(${hexVar("--down")})`,
      borderUpColor: `hsl(${hexVar("--up")})`,
      borderDownColor: `hsl(${hexVar("--down")})`,
      wickUpColor: `hsl(${hexVar("--up")})`,
      wickDownColor: `hsl(${hexVar("--down")})`,
    });
    volRef.current = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });

    return () => {
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      volRef.current = null;
      overlayRefs.current = [];
      indicatorRefs.current = [];
      markersRef.current = null;
    };
  }, [height]);

  useEffect(() => {
    const chart = chartRef.current;
    const main = mainRef.current;
    const vol = volRef.current;
    if (!chart || !main || !vol || candles.length === 0) return;

    main.setData(
      candles.map((c) => ({
        time: c.ts as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );
    vol.setData(
      candles.map((c) => ({
        time: c.ts as Time,
        value: c.volume,
        color: c.close >= c.open ? `hsl(${hexVar("--up")} / 0.4)` : `hsl(${hexVar("--down")} / 0.4)`,
      }))
    );

    // Clear old overlays
    for (const s of overlayRefs.current) chart.removeSeries(s);
    overlayRefs.current = [];
    for (const s of indicatorRefs.current) chart.removeSeries(s as ISeriesApi<"Line">);
    indicatorRefs.current = [];

    const closes = candles.map((c) => c.close);
    const addLine = (data: { time: Time; value: number }[], color: string, title: string, width: 1 | 2 = 1) => {
      const s = chart.addSeries(LineSeries, { color, lineWidth: width, title, priceLineVisible: false, lastValueVisible: false });
      s.setData(data.filter((d) => Number.isFinite(d.value)));
      overlayRefs.current.push(s);
    };

    if (overlays?.sma) {
      const sma50 = sma(closes, 50);
      addLine(candles.map((c, i) => ({ time: c.ts as Time, value: sma50[i] })), "#3b82f6", "SMA 50");
      const sma200 = sma(closes, 200);
      addLine(candles.map((c, i) => ({ time: c.ts as Time, value: sma200[i] })), "#f59e0b", "SMA 200");
    }
    if (overlays?.ema) {
      const ema20 = ema(closes, 20);
      addLine(candles.map((c, i) => ({ time: c.ts as Time, value: ema20[i] })), "#8b5cf6", "EMA 20");
    }
    if (overlays?.bollinger) {
      const bands = bollinger(closes, 20, 2);
      addLine(candles.map((c, i) => ({ time: c.ts as Time, value: bands.upper[i] })), "#64748b", "BB upper");
      addLine(candles.map((c, i) => ({ time: c.ts as Time, value: bands.lower[i] })), "#64748b", "BB lower");
    }
    if (overlays?.rsi) {
      const r = rsi(closes, 14);
      const s = chart.addSeries(LineSeries, {
        color: "#14b8a6",
        title: "RSI 14",
        lineWidth: 1,
        priceScaleId: "rsi",
      });
      chart.priceScale("rsi").applyOptions({ scaleMargins: { top: 0.88, bottom: 0 } });
      s.setData(
        candles.map((c, i) => ({ time: c.ts as Time, value: r[i] })).filter((d) => Number.isFinite(d.value))
      );
      indicatorRefs.current.push(s);
    }
    if (overlays?.macd) {
      const m = macdCalc(closes);
      const s = chart.addSeries(HistogramSeries, {
        color: `hsl(${hexVar("--primary")} / 0.5)`,
        title: "MACD hist",
        priceScaleId: "macd",
      });
      chart.priceScale("macd").applyOptions({ scaleMargins: { top: 0.88, bottom: 0 } });
      s.setData(
        candles.map((c, i) => ({ time: c.ts as Time, value: m.hist[i] })).filter((d) => Number.isFinite(d.value))
      );
      indicatorRefs.current.push(s);
    }

    if (markersRef.current) {
      markersRef.current.setMarkers([]);
    }
    if (markers && markers.length > 0) {
      markersRef.current = createSeriesMarkers(
        main,
        markers as SeriesMarker<Time>[]
      );
    }

    chart.timeScale().fitContent();
  }, [candles, overlays, markers]);

  return (
    <div className="relative w-full" style={{ height }}>
      <div ref={containerRef} className="h-full w-full" data-testid="price-chart" />
    </div>
  );
}
