import { useEffect, useState } from "react";
import type { ChartKind, ChartTimeframe } from "./types";
import { useDisplayCurrency } from "../../hooks/useDisplayCurrency";
import { useT } from "../../i18n";
import { TerminalBadge } from "../../components/terminal/TerminalBadge";
import { TerminalButton } from "../../components/terminal/TerminalButton";
import { TerminalInput } from "../../components/terminal/TerminalInput";
import { TerminalTooltip } from "../../components/terminal/TerminalTooltip";
import {
  ALT_CHART_PARAMS_EVENT,
  ALT_CHART_PARAMS_STORAGE_KEY,
  DEFAULT_ALT_CHART_PARAMS,
  sanitizeAlternativeChartParams,
  type AlternativeChartParams,
} from "./alternativeChartTransforms";

const TIMEFRAMES: Array<{ label: string; value: ChartTimeframe }> = [
  { label: "1m", value: "1m" },
  { label: "2m", value: "2m" },
  { label: "5m", value: "5m" },
  { label: "15m", value: "15m" },
  { label: "30m", value: "30m" },
  { label: "1H", value: "1h" },
  { label: "4H", value: "4h" },
  { label: "1D", value: "1D" },
  { label: "1W", value: "1W" },
  { label: "1M", value: "1M" },
];

type Props = {
  symbol: string;
  ltp: number | null;
  changePct: number | null;
  ohlc: { open: number; high: number; low: number; close: number } | null;
  ohlcv?: { open: number; high: number; low: number; close: number; volume?: number | null } | null;
  timeframe: ChartTimeframe;
  onTimeframeChange: (tf: ChartTimeframe) => void;
  supportedTimeframes?: ChartTimeframe[];
  chartType: ChartKind;
  onChartTypeChange: (kind: ChartKind) => void;
  showIndicators: boolean;
  onToggleIndicators: () => void;
  extended?: boolean;
  onExtendedChange?: (v: boolean) => void;
  liveStatus?: "live" | "delayed" | "disconnected";
};

export function SharedChartToolbar({
  symbol,
  ltp,
  changePct,
  ohlc,
  ohlcv,
  timeframe,
  onTimeframeChange,
  supportedTimeframes,
  chartType,
  onChartTypeChange,
  showIndicators,
  onToggleIndicators,
  extended = false,
  onExtendedChange,
  liveStatus,
}: Props) {
  const t = useT();
  const { formatDisplayMoney } = useDisplayCurrency();
  const [altParams, setAltParams] = useState<AlternativeChartParams>(DEFAULT_ALT_CHART_PARAMS);
  const pctBadgeVariant: "neutral" | "success" | "danger" =
    changePct === null ? "neutral" : changePct >= 0 ? "success" : "danger";

  const isDailyPlus = ["1D", "1W", "1M"].includes(timeframe);
  const liveStatusClass =
    liveStatus === "live"
      ? "text-terminal-pos border-terminal-pos"
      : liveStatus === "delayed"
      ? "text-terminal-warn border-terminal-warn"
      : "text-terminal-neg border-terminal-neg";

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ALT_CHART_PARAMS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AlternativeChartParams>;
      setAltParams(sanitizeAlternativeChartParams(parsed));
    } catch {
      // ignore invalid saved params
    }
  }, []);

  const updateAltParams = (patch: Partial<AlternativeChartParams>) => {
    setAltParams((prev) => {
      const next = sanitizeAlternativeChartParams({ ...prev, ...patch });
      try {
        localStorage.setItem(ALT_CHART_PARAMS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore local storage failures
      }
      window.dispatchEvent(new CustomEvent(ALT_CHART_PARAMS_EVENT, { detail: next }));
      return next;
    });
  };

  const showAltChartParams =
    chartType === "renko" ||
    chartType === "kagi" ||
    chartType === "point_figure" ||
    chartType === "line_break";

  return (
    <div className="rounded border border-terminal-border bg-terminal-panel px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Market Data Strip */}
        <div className="flex items-center gap-3 border-r border-terminal-border pr-4">
          <TerminalBadge variant="accent" size="sm">
            {symbol}
          </TerminalBadge>

          <div className="tabular-nums font-bold text-terminal-text">
            {ltp === null ? "-" : formatDisplayMoney(ltp)}
          </div>

          <TerminalBadge variant={pctBadgeVariant} size="sm" className="tabular-nums font-bold">
            {changePct === null ? "-" : `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`}
          </TerminalBadge>
          {liveStatus && (
            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${liveStatusClass}`}>
              <span className={`inline-block h-1.5 w-1.5 rounded-full ${liveStatus === "live" ? "animate-pulse bg-current" : "bg-current"}`} />
              {t(liveStatus.toUpperCase())}
            </span>
          )}

          <div className="hidden tabular-nums text-terminal-muted xl:block">
            <span className="mr-2">O:{(ohlcv ?? ohlc)?.open?.toFixed(2) ?? "-"}</span>
            <span className="mr-2">H:{(ohlcv ?? ohlc)?.high?.toFixed(2) ?? "-"}</span>
            <span className="mr-2">L:{(ohlcv ?? ohlc)?.low?.toFixed(2) ?? "-"}</span>
            <span className="mr-2">C:{(ohlcv ?? ohlc)?.close?.toFixed(2) ?? "-"}</span>
            <span>V:{Number.isFinite(Number(ohlcv?.volume)) ? Number(ohlcv?.volume).toLocaleString() : "-"}</span>
          </div>
        </div>

        {/* Controls Strip (Horizontal) */}
        <div className="flex flex-1 items-center justify-between">
          <div className="flex items-center gap-1">
            <span className="mr-2 text-[10px] font-bold text-terminal-muted uppercase tracking-wider">{t("Timing")}</span>
            {TIMEFRAMES.filter((tf) => !supportedTimeframes || supportedTimeframes.includes(tf.value)).map((tf) => (
              <button
                key={tf.value}
                type="button"
                className={`min-w-8 px-1.5 py-0.5 rounded-sm border text-[10px] font-bold transition-colors ${
                  timeframe === tf.value
                    ? "bg-terminal-accent/20 border-terminal-accent text-terminal-accent"
                    : "bg-transparent border-terminal-border text-terminal-muted hover:text-terminal-text"
                }`}
                onClick={() => onTimeframeChange(tf.value)}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-terminal-border" />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isDailyPlus}
              className={`px-2 py-0.5 rounded-sm border text-[10px] font-bold uppercase transition-colors ${
                extended
                  ? "bg-terminal-accent/20 border-terminal-accent text-terminal-accent"
                  : "bg-transparent border-terminal-border text-terminal-muted hover:text-terminal-text"
              } ${isDailyPlus ? "opacity-30 cursor-not-allowed" : ""}`}
              onClick={() => onExtendedChange?.(!extended)}
              title={t("Toggle Extended Hours (Pre/Post Market)")}
            >
              ETH
            </button>
          </div>

          <div className="h-4 w-px bg-terminal-border" />

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-terminal-muted uppercase tracking-wider">{t("Type")}</span>
            <select
              value={chartType}
              onChange={(e) => onChartTypeChange(e.target.value as ChartKind)}
              className="bg-terminal-bg border border-terminal-border rounded-sm px-2 py-0.5 text-[10px] font-bold text-terminal-text focus:outline-none focus:border-terminal-accent"
            >
              <option value="candle">{t("Candlestick")}</option>
              <option value="line">{t("Line")}</option>
              <option value="area">{t("Area")}</option>
              <option value="baseline">{t("Baseline")}</option>
              <option value="renko">{t("Renko")}</option>
              <option value="kagi">{t("Kagi")}</option>
              <option value="point_figure">{t("Point & Figure")}</option>
              <option value="line_break">{t("Line Break")}</option>
              <option value="footprint">{t("Footprint · Orderflow")}</option>
            </select>
          </div>

          {showAltChartParams ? (
            <>
              <div className="h-4 w-px bg-terminal-border" />
              <div className="flex items-center gap-1">
                {chartType === "renko" ? (
                  <TerminalInput
                    as="input"
                    value={String(altParams.renkoBrickSize)}
                    onChange={(e) => updateAltParams({ renkoBrickSize: Number(e.target.value) })}
                    className="h-6 w-16 text-[10px]"
                    size="sm"
                    tone="ui"
                    aria-label={t("Renko brick size")}
                  />
                ) : null}
                {chartType === "kagi" ? (
                  <TerminalInput
                    as="input"
                    value={String(altParams.kagiReversal)}
                    onChange={(e) => updateAltParams({ kagiReversal: Number(e.target.value) })}
                    className="h-6 w-16 text-[10px]"
                    size="sm"
                    tone="ui"
                    aria-label={t("Kagi reversal amount")}
                  />
                ) : null}
                {chartType === "point_figure" ? (
                  <>
                    <TerminalInput
                      as="input"
                      value={String(altParams.pointFigureBoxSize)}
                      onChange={(e) => updateAltParams({ pointFigureBoxSize: Number(e.target.value) })}
                      className="h-6 w-14 text-[10px]"
                      size="sm"
                      tone="ui"
                      aria-label={t("Point and figure box size")}
                    />
                    <TerminalInput
                      as="input"
                      value={String(altParams.pointFigureReversalBoxes)}
                      onChange={(e) => updateAltParams({ pointFigureReversalBoxes: Number(e.target.value) })}
                      className="h-6 w-14 text-[10px]"
                      size="sm"
                      tone="ui"
                      aria-label={t("Point and figure reversal boxes")}
                    />
                  </>
                ) : null}
                {chartType === "line_break" ? (
                  <TerminalInput
                    as="input"
                    value={String(altParams.lineBreakCount)}
                    onChange={(e) => updateAltParams({ lineBreakCount: Number(e.target.value) })}
                    className="h-6 w-14 text-[10px]"
                    size="sm"
                    tone="ui"
                    aria-label={t("Line break count")}
                  />
                ) : null}
              </div>
            </>
          ) : null}

          <div className="h-4 w-px bg-terminal-border" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              className={`px-3 py-0.5 rounded-sm border text-[10px] font-bold uppercase transition-colors ${
                showIndicators
                  ? "bg-terminal-accent/20 border-terminal-accent text-terminal-accent"
                  : "bg-transparent border-terminal-border text-terminal-muted hover:text-terminal-text"
              }`}
              onClick={onToggleIndicators}
            >
              {t("Indicators")}
            </button>

            <TerminalTooltip content={t("Drawing tools (stub)")}>
              <span>
                <button
                  type="button"
                  className="px-3 py-0.5 rounded-sm border border-terminal-border text-[10px] font-bold text-terminal-muted uppercase hover:text-terminal-text"
                >
                  {t("Draw")}
                </button>
              </span>
            </TerminalTooltip>
          </div>
        </div>
      </div>
    </div>
  );
}
