import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { useMarketStatus } from "../hooks/useStocks";
import { useQuotesStore, useQuotesStream } from "../realtime/useQuotesStream";
import logo from "../assets/logo.png";
import { AsciiHero } from "./AsciiHero";
import { useT } from "../i18n";

function fmt(value?: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export function HomePage() {
  const t = useT();
  const navigate = useNavigate();
  const { data: marketStatus } = useMarketStatus();
  const { subscribe, unsubscribe } = useQuotesStream("NSE");
  const ticks = useQuotesStore((s) => s.ticksByToken);

  useEffect(() => {
    subscribe(["NIFTY", "BANKNIFTY", "INDIAVIX"]);
    return () => unsubscribe(["NIFTY", "BANKNIFTY", "INDIAVIX"]);
  }, [subscribe, unsubscribe]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === "e") {
        navigate("/equity/stocks");
      }
      if (key === "f") {
        navigate("/fno");
      }
      if (key === "b") {
        navigate("/backtesting");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const statusPayload = marketStatus as {
    marketState?: Array<{ marketStatus?: string }>;
    nifty50?: number | null;
    nifty50Pct?: number | null;
    usdInr?: number | null;
  } | undefined;

  const marketOpen = String(statusPayload?.marketState?.[0]?.marketStatus || "").toUpperCase() === "OPEN";
  const nifty = ticks["NSE:NIFTY"]?.ltp ?? (typeof statusPayload?.nifty50 === "number" ? statusPayload.nifty50 : null);
  const niftyPct = ticks["NSE:NIFTY"]?.change_pct ?? (typeof statusPayload?.nifty50Pct === "number" ? statusPayload.nifty50Pct : null);
  const bank = ticks["NSE:BANKNIFTY"]?.ltp ?? null;
  const bankPct = ticks["NSE:BANKNIFTY"]?.change_pct ?? null;
  const vix = ticks["NSE:INDIAVIX"]?.ltp ?? null;

  return (
    <div className="flex h-screen flex-col bg-terminal-bg text-terminal-text">
      <div className="border-b border-terminal-border bg-terminal-panel px-4 py-3">
        <div className="flex items-start justify-between gap-4">
          <img src={logo} alt="OpenTerminalUI" className="h-12 w-auto object-contain" />
          <div className="text-right">
            <div className="text-lg font-semibold uppercase tracking-widest text-terminal-accent">OpenTerminal UI</div>
            <div className="text-xs uppercase tracking-wide text-terminal-muted">{t("Trading Analytics Workspace")}</div>
          </div>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <AsciiHero
          className="absolute inset-0 h-full w-full rounded-none border-0 bg-transparent opacity-55"
          palette="amber"
          quality="med"
          glow={0.7}
        />

        <div className="absolute inset-0 z-10 overflow-auto p-6">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-3">
            <button
              onClick={() => navigate("/equity/stocks")}
              className="group rounded border border-terminal-border bg-terminal-panel/80 p-5 text-left backdrop-blur-[1px] hover:border-terminal-accent"
            >
              <div className="text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Equity & Analysis")}</div>
              <ul className="mt-3 space-y-1 text-xs text-terminal-muted">
                <li>{t("Stock Charts")}</li>
                <li>{t("Screener")}</li>
                <li>{t("Fundamentals")}</li>
                <li>{t("Valuation (DCF)")}</li>
                <li>{t("Peer Comparison")}</li>
                <li>{t("Backtest")}</li>
                <li>{t("News & Sentiment")}</li>
                <li>{t("Alerts")}</li>
              </ul>
              <div className="mt-4 inline-block rounded border border-terminal-border px-3 py-1 text-xs text-terminal-accent group-hover:border-terminal-accent">{t("OPEN →")}</div>
            </button>

            <button
              onClick={() => navigate("/fno")}
              className="group rounded border border-terminal-border bg-terminal-panel/80 p-5 text-left backdrop-blur-[1px] hover:border-terminal-accent"
            >
              <div className="text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Futures & Options")}</div>
              <ul className="mt-3 space-y-1 text-xs text-terminal-muted">
                <li>{t("Option Chain")}</li>
                <li>{t("Greeks Dashboard")}</li>
                <li>{t("OI Analysis")}</li>
                <li>{t("Strategy Builder")}</li>
                <li>{t("PCR Tracker")}</li>
                <li>{t("IV Surface")}</li>
                <li>{t("F&O Heatmap")}</li>
                <li>{t("Expiry Dashboard")}</li>
              </ul>
              <div className="mt-4 inline-block rounded border border-terminal-border px-3 py-1 text-xs text-terminal-accent group-hover:border-terminal-accent">{t("OPEN →")}</div>
            </button>

            <button
              onClick={() => navigate("/backtesting")}
              className="group rounded border border-terminal-border bg-terminal-panel/80 p-5 text-left backdrop-blur-[1px] hover:border-terminal-accent"
            >
              <div className="text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Backtesting Lab")}</div>
              <ul className="mt-3 space-y-1 text-xs text-terminal-muted">
                <li>{t("Daily OHLCV fetch")}</li>
                <li>{t("Built-in SMA strategy")}</li>
                <li>{t("Python script strategy runner")}</li>
                <li>{t("Queued job execution")}</li>
                <li>{t("Status polling + result retrieval")}</li>
                <li>{t("Equity curve + metrics")}</li>
                <li>{t("Trade blotter + logs")}</li>
                <li>{t("Paper trading isolation")}</li>
              </ul>
              <div className="mt-4 inline-block rounded border border-terminal-border px-3 py-1 text-xs text-terminal-accent group-hover:border-terminal-accent">{t("OPEN →")}</div>
            </button>
          </div>
        </div>
      </div>

      <div className="border-t border-terminal-border bg-terminal-panel px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className={marketOpen ? "text-terminal-pos" : "text-terminal-neg"}>● {marketOpen ? t("OPEN") : t("CLOSED")}</span>
          <span>NIFTY: {fmt(nifty)} ({niftyPct === null || niftyPct === undefined ? "-" : `${niftyPct >= 0 ? "+" : ""}${niftyPct.toFixed(2)}%`})</span>
          <span>BANKNIFTY: {fmt(bank)} ({bankPct === null || bankPct === undefined ? "-" : `${bankPct >= 0 ? "+" : ""}${bankPct.toFixed(2)}%`})</span>
          <span>India VIX: {fmt(vix)}</span>
          <span className="ml-auto text-terminal-muted">{t("Press E for Equity | F for F&O | B for Backtesting")}</span>
        </div>
      </div>
    </div>
  );
}
