export const metadata = { title: "Risk disclosure" };

const SECTIONS: { h: string; p: string[] }[] = [
  {
    h: "1. What TradeMind AI is",
    p: [
      "TradeMind AI is a software tool for market research, historical backtesting and simulated (paper) trading of Indian equities. It is not a broker, not a SEBI-registered investment adviser, not a research analyst, and not a portfolio manager.",
      "Nothing in the product is investment advice, a solicitation, or an offer to buy or sell any security. No communication from TradeMind AI should be treated as a recommendation tailored to your situation.",
    ],
  },
  {
    h: "2. Real and historical data",
    p: [
      "Prices, quotes and charts are real NSE/BSE market data from Yahoo Finance (free public data, which may be delayed or have gaps) and are labelled YAHOO_LIVE. Backtests use historical data. Paper orders do not reach an exchange.",
      "Historical data carries survivorship bias (delisted companies are typically absent), gaps, and restatement risk. Backtest results computed on such data are optimistic and will differ from live results.",
    ],
  },
  {
    h: "3. Risks of trading",
    p: [
      "Trading and investing in equities involves substantial risk, including the total loss of capital. Leverage, intraday products and illiquid names increase that risk.",
      "Past performance — whether real, backtested or simulated — is not indicative of future results. Any strategy, including the ones shipped in the Strategy Lab, can lose money for extended periods.",
      "No metric shown in TradeMind AI (Sharpe ratio, drawdown, win rate or any other) constitutes a guarantee of performance. There are no guaranteed-return configurations anywhere in the product, and none will be added.",
    ],
  },
  {
    h: "4. Live trading",
    p: [
      "Live order placement is disabled by default at the platform level, requires a broker connection via the broker's official OAuth flow, and requires your explicit per-order confirmation. Orders are never placed autonomously.",
      "Broker connectivity depends on the broker's API availability; status shown in-app reflects the latest known state and may be delayed. An order is only ever shown as successful after the broker confirms it.",
      "You are responsible for compliance with SEBI regulations (including any algo-trading requirements), your broker's terms, and applicable law. Treat regulatory review as an external prerequisite, not something the software asserts.",
    ],
  },
  {
    h: "5. No liability",
    p: [
      "TradeMind AI is provided as-is without warranties of any kind. To the maximum extent permitted by law, the authors are not liable for any losses arising from use of the software, its data, or its calculations.",
      "Cost models (brokerage, STT, exchange charges, GST, stamp duty) are indicative and configurable. Always verify against your broker's official charge schedule.",
    ],
  },
];

export default function RiskDisclosurePage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">Risk disclosure</h1>
      <p className="mt-1 text-sm text-muted-foreground">Version 2026-12-01 · read alongside the Terms of Use</p>
      <div className="mt-8 space-y-8">
        {SECTIONS.map((s) => (
          <section key={s.h}>
            <h2 className="text-lg font-semibold">{s.h}</h2>
            {s.p.map((p) => (
              <p key={p.slice(0, 40)} className="mt-2 text-sm leading-relaxed text-muted-foreground">{p}</p>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
