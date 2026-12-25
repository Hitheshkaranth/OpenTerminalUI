import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { useT } from "../../i18n";
import { useMarketStatus } from "../../hooks/useStocks";
import { useQuotesStore, useQuotesStream } from "../../realtime/useQuotesStream";
import { useSettingsStore } from "../../store/settingsStore";
import { MissionControlPanel } from "./MissionControlPanel";

type MarketCell = {
  key: string;
  label: string;
  token: string;
};

const MARKET_CELLS: MarketCell[] = [
  { key: "nifty", label: "NIFTY 50", token: "NIFTY" },
  { key: "banknifty", label: "BANK NIFTY", token: "BANKNIFTY" },
  { key: "vix", label: "INDIA VIX", token: "INDIAVIX" },
];

function formatNum(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "--";
  return value.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function pctClass(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "text-terminal-muted";
  return value >= 0 ? "text-terminal-pos" : "text-terminal-neg";
}

export function MissionControlGrid() {
  const t = useT();
  const navigate = useNavigate();
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const { data: marketStatus } = useMarketStatus();
  const { subscribe, unsubscribe } = useQuotesStream(selectedMarket);
  const ticksByToken = useQuotesStore((s) => s.ticksByToken);

  useEffect(() => {
    const tokens = MARKET_CELLS.map((cell) => cell.token);
    subscribe(tokens);
    return () => unsubscribe(tokens);
  }, [subscribe, unsubscribe]);

  const marketRows = useMemo(
    () =>
      MARKET_CELLS.map((cell) => {
        const streamKey = `${selectedMarket.toUpperCase()}:${cell.token}`;
        const tick = ticksByToken[streamKey];
        const ltp = Number.isFinite(Number(tick?.ltp)) ? Number(tick?.ltp) : null;
        const changePct = Number.isFinite(Number(tick?.change_pct)) ? Number(tick?.change_pct) : null;
        return { ...cell, ltp, changePct };
      }),
    [selectedMarket, ticksByToken],
  );

  const marketState = String(
    (marketStatus as { marketState?: Array<{ marketStatus?: string }> } | undefined)?.marketState?.[0]?.marketStatus ??
      "unknown",
  ).toUpperCase();
  const marketOpen = marketState === "OPEN";

  return (
    <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
      <MissionControlPanel title={t("Market Pulse")} accent={marketOpen ? "pos" : "neg"}>
        <div className="space-y-2">
          {marketRows.map((row) => (
            <div key={row.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 rounded-sm border border-terminal-border/80 px-2 py-1.5">
              <span className="ot-type-label text-terminal-text">{t(row.label)}</span>
              <span className="ot-type-data text-terminal-text">{formatNum(row.ltp)}</span>
              <span className={`ot-type-data ${pctClass(row.changePct)}`}>
                {row.changePct == null ? "--" : `${row.changePct >= 0 ? "+" : ""}${row.changePct.toFixed(2)}%`}
              </span>
            </div>
          ))}
        </div>
      </MissionControlPanel>

      <MissionControlPanel title={t("Launch Matrix")}>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/stocks")}>
            {t("Equity Market")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/screener")}>
            {t("Screener")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/factors")}>
            {t("Factors")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/alpha-zoo")}>
            {t("Alpha Zoo")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/research-autopilot")}>
            {t("Research Autopilot")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/strategy-export")}>
            {t("Strategy Export")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/intelligence-timeline")}>
            {t("Intelligence")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/saved-views")}>
            {t("Saved Views")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/portfolio")}>
            {t("Portfolio")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/shadow-account")}>
            {t("Shadow Account")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/backtesting")}>
            {t("Backtesting")}
          </button>
          <button type="button" className="rounded-sm border border-terminal-border px-2 py-2 text-xs text-terminal-text hover:border-terminal-accent" onClick={() => navigate("/equity/launchpad")}>
            {t("Launchpad")}
          </button>
        </div>
      </MissionControlPanel>

      <MissionControlPanel title={t("System Snapshot")}>
        <div className="space-y-2 text-xs">
          <div className="rounded-sm border border-terminal-border/80 px-2 py-1.5">
            <span className="text-terminal-muted">{t("Data Mode")}</span>
            <span className="ml-2 text-terminal-text">{t("{market} stream relay", { market: selectedMarket.toUpperCase() })}</span>
          </div>
          <div className="rounded-sm border border-terminal-border/80 px-2 py-1.5">
            <span className="text-terminal-muted">{t("Market State")}</span>
            <span className={`ml-2 ${marketOpen ? "text-terminal-pos" : "text-terminal-neg"}`}>{t(marketState)}</span>
          </div>
          <div className="rounded-sm border border-terminal-border/80 px-2 py-1.5">
            <span className="text-terminal-muted">{t("Keyboard")}</span>
            <span className="ml-2 text-terminal-text">{t("Ctrl/Cmd+K palette, arrows + enter in rail")}</span>
          </div>
        </div>
      </MissionControlPanel>
    </div>
  );
}
