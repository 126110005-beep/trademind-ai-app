"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MAX_SCREENER_FILE_BYTES, parseScreenerCsv, ScreenerCsvError, type ScreenerHistory } from "@/lib/screener/csv";
import { summarizeRobustness, type RobustnessRow, type RobustnessSummary } from "@/lib/screener/robustness";
import { screenHistories } from "@/lib/screener/screen";
import { fmtINR } from "@/lib/utils";

const ROBUSTNESS_STRATEGIES = [
  { id: "sma_crossover", label: "SMA Crossover" },
  { id: "rsi_mean_reversion", label: "RSI Mean Reversion" },
  { id: "donchian_breakout", label: "Donchian Breakout" },
  { id: "bollinger_reversion", label: "Bollinger Reversion" },
];

export default function ScreenerPage() {
  const [histories, setHistories] = useState<ScreenerHistory[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [closeAboveSma20, setCloseAboveSma20] = useState(false);
  const [rsiEnabled, setRsiEnabled] = useState(false);
  const [rsiThreshold, setRsiThreshold] = useState("30");
  const [strategyId, setStrategyId] = useState(ROBUSTNESS_STRATEGIES[1].id);
  const [study, setStudy] = useState<{ rows: RobustnessRow[]; summary: RobustnessSummary; skipped: number } | null>(null);
  const [studyError, setStudyError] = useState("");
  const [studyBusy, setStudyBusy] = useState(false);

  const rsiValue = Number(rsiThreshold);
  const validRsi = !rsiEnabled || (Number.isFinite(rsiValue) && rsiValue > 0 && rsiValue < 100);
  const results = useMemo(() => {
    if (!histories || !validRsi) return null;
    return screenHistories(histories, {
      closeAboveSma20,
      rsiBelow: rsiEnabled ? rsiValue : null,
    });
  }, [histories, closeAboveSma20, rsiEnabled, rsiValue, validRsi]);

  const loadFile = async (file: File | undefined) => {
    setError("");
    setHistories(null);
    setFileName("");
    setStudy(null);
    setStudyError("");
    if (!file) return;
    if (file.size > MAX_SCREENER_FILE_BYTES) {
      setError("CSV files must be 5 MB or smaller.");
      return;
    }

    try {
      const parsed = parseScreenerCsv(await file.text());
      setHistories(parsed);
      setFileName(file.name);
    } catch (cause) {
      setError(cause instanceof ScreenerCsvError || cause instanceof Error
        ? cause.message
        : "The selected file could not be read.");
    }
  };

  const runRobustness = async () => {
    setStudyError("");
    setStudy(null);
    if (!histories) {
      setStudyError("Import a CSV before running a robustness check.");
      return;
    }
    if (histories.length > 30) {
      setStudyError("For predictable browser performance, use a CSV with no more than 30 symbols.");
      return;
    }
    const eligible = histories.filter((history) => history.candles.length >= 60);
    if (eligible.length === 0) {
      setStudyError("At least one symbol needs 60 daily candles.");
      return;
    }

    setStudyBusy(true);
    try {
      const [{ runBacktest }, { DEFAULT_FEE_CONFIG }] = await Promise.all([
        import("@/lib/engine/backtest"),
        import("@/lib/engine/types"),
      ]);
      const rows: RobustnessRow[] = [];
      for (const history of eligible) {
        const result = runBacktest({
          strategyId,
          symbol: history.symbol,
          label: `${history.symbol} robustness run`,
          candles: history.candles,
          params: {},
          config: {
            ...DEFAULT_FEE_CONFIG,
            sensitivity: { ...DEFAULT_FEE_CONFIG.sensitivity, enabled: false },
            walkForward: { ...DEFAULT_FEE_CONFIG.walkForward, enabled: false },
          },
          dataInfo: { source: "USER_SUPPLIED_CSV", missingBars: 0 },
        });
        rows.push({
          symbol: history.symbol,
          bars: history.candles.length,
          totalReturnPct: result.metrics.totalReturnPct,
          cagrPct: result.metrics.cagrPct,
          maxDrawdownPct: result.metrics.maxDrawdownPct,
          sharpe: result.metrics.sharpe,
          trades: result.metrics.totalTrades,
          winRatePct: result.metrics.winRatePct,
        });
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      setStudy({
        rows,
        summary: summarizeRobustness(rows),
        skipped: histories.length - eligible.length,
      });
    } catch (cause) {
      setStudyError(cause instanceof Error ? cause.message : "The robustness check could not be completed.");
    } finally {
      setStudyBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold">Technical screener</h1>
          <p className="text-sm text-muted-foreground">Scan daily candles from a CSV you provide.</p>
        </div>
        <Badge variant="secondary" className="ml-auto">Local file · no upload</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Import daily candles</CardTitle>
          <CardDescription>
            The CSV is parsed in this browser and is not sent to TradeMind. Use data you have permission to use.
            Required columns: symbol, date (YYYY-MM-DD), open, high, low, close. Volume is optional.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="screener-csv">CSV file (maximum 5 MB)</Label>
          <Input id="screener-csv" type="file" accept=".csv,text/csv" onChange={(event) => void loadFile(event.currentTarget.files?.[0])} />
          <p className="break-all text-xs text-muted-foreground">
            Example format only: <code>symbol,date,open,high,low,close,volume</code>
          </p>
          {fileName && <p className="text-xs text-muted-foreground">Loaded {fileName} · {histories?.reduce((n, item) => n + item.candles.length, 0)} rows across {histories?.length} symbols</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily filters</CardTitle>
          <CardDescription>Indicators use closing prices, sorted by date. A filter is applied only when selected.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={closeAboveSma20} onChange={(event) => setCloseAboveSma20(event.target.checked)} />
            Close above SMA 20
          </label>
          <div className="grid gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={rsiEnabled} onChange={(event) => setRsiEnabled(event.target.checked)} />
              RSI 14 below threshold
            </label>
            <Input
              aria-label="RSI threshold"
              type="number"
              min="1"
              max="99"
              step="1"
              value={rsiThreshold}
              disabled={!rsiEnabled}
              onChange={(event) => setRsiThreshold(event.target.value)}
            />
            {rsiEnabled && !validRsi && <p role="alert" className="text-xs text-danger">Enter an RSI threshold greater than 0 and less than 100.</p>}
          </div>
        </CardContent>
      </Card>

      {results && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Matches ({results.matches.length})</CardTitle>
            <CardDescription>
              User-supplied historical data · not live market data.
              {results.insufficientHistory > 0 && ` ${results.insufficientHistory} symbol(s) skipped because indicator history was insufficient.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            {results.matches.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground">No symbols match the selected filters.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Symbol</TableHead>
                    <TableHead>Latest date</TableHead>
                    <TableHead className="text-right">Close</TableHead>
                    <TableHead className="text-right">SMA 20</TableHead>
                    <TableHead className="text-right">RSI 14</TableHead>
                    <TableHead className="text-right">Bars</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.matches.map((match) => (
                    <TableRow key={match.symbol}>
                      <TableCell className="font-medium">{match.symbol}</TableCell>
                      <TableCell>{match.date}</TableCell>
                      <TableCell className="text-right tabular">{fmtINR(match.close, true)}</TableCell>
                      <TableCell className="text-right tabular">{match.sma20 === null ? "—" : fmtINR(match.sma20, true)}</TableCell>
                      <TableCell className="text-right tabular">{match.rsi14 === null ? "—" : match.rsi14.toFixed(1)}</TableCell>
                      <TableCell className="text-right tabular">{match.candles}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cross-symbol robustness</CardTitle>
          <CardDescription>
            Run one built-in strategy independently across the imported symbols. Uses default paper-backtest assumptions, with sensitivity/walk-forward extras disabled for speed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="grid flex-1 gap-1.5">
              <Label htmlFor="robustness-strategy">Strategy</Label>
              <Select value={strategyId} onValueChange={(value) => {
                setStrategyId(value);
                setStudy(null);
              }}>
                <SelectTrigger id="robustness-strategy"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROBUSTNESS_STRATEGIES.map((strategy) => (
                    <SelectItem key={strategy.id} value={strategy.id}>{strategy.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={() => void runRobustness()} disabled={studyBusy || !histories}>
              {studyBusy ? "Running locally…" : "Run robustness check"}
            </Button>
          </div>
          {studyError && <p role="alert" className="text-sm text-danger">{studyError}</p>}
          {study && (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                User-supplied data only · {study.summary.analyzedSymbols} symbols analyzed
                {study.skipped > 0 && ` · ${study.skipped} skipped (fewer than 60 bars)`}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StudyMetric label="Positive total returns" value={`${study.summary.positiveReturnSymbols} / ${study.summary.analyzedSymbols}`} />
                <StudyMetric label="Median CAGR" value={`${study.summary.medianCagrPct.toFixed(1)}%`} />
                <StudyMetric label="Median max drawdown" value={`${study.summary.medianMaxDrawdownPct.toFixed(1)}%`} />
                <StudyMetric label="Worst max drawdown" value={`${study.summary.worstMaxDrawdownPct.toFixed(1)}%`} />
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Symbol</TableHead>
                      <TableHead className="text-right">Bars</TableHead>
                      <TableHead className="text-right">Total return</TableHead>
                      <TableHead className="text-right">CAGR</TableHead>
                      <TableHead className="text-right">Max drawdown</TableHead>
                      <TableHead className="text-right">Sharpe</TableHead>
                      <TableHead className="text-right">Trades</TableHead>
                      <TableHead className="text-right">Win rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {study.rows.map((row) => (
                      <TableRow key={row.symbol}>
                        <TableCell className="font-medium">{row.symbol}</TableCell>
                        <TableCell className="text-right tabular">{row.bars}</TableCell>
                        <TableCell className="text-right tabular">{row.totalReturnPct.toFixed(1)}%</TableCell>
                        <TableCell className="text-right tabular">{row.cagrPct.toFixed(1)}%</TableCell>
                        <TableCell className="text-right tabular">{row.maxDrawdownPct.toFixed(1)}%</TableCell>
                        <TableCell className="text-right tabular">{row.sharpe.toFixed(2)}</TableCell>
                        <TableCell className="text-right tabular">{row.trades}</TableCell>
                        <TableCell className="text-right tabular">{row.winRatePct.toFixed(1)}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-xs text-muted-foreground">
                Results are shown by symbol, not ranked. They use the engine&apos;s default ₹10,00,000 starting capital, position sizing, slippage and Indian charges. Historical simulations are not predictions or investment advice.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs leading-relaxed text-muted-foreground">
        A historical filter is not a buy/sell signal or financial advice. CSV quality, missing sessions, corporate actions and survivorship bias can materially change results.
      </p>
    </div>
  );
}

function StudyMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-secondary/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular">{value}</p>
    </div>
  );
}
