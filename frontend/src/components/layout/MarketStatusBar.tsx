import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, CircleDot, Languages } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useMarketStatus } from "../../hooks/useStocks";
import { useAlertsStore } from "../../store/alertsStore";
import { useQuotesStore } from "../../realtime/useQuotesStream";
import { useProvidersStatus } from "../../api/providers";
import { useAgentStore } from "../../agent/agentStore";
import { LANGUAGE_OPTIONS, useLanguageStore, useT, type Language } from "../../i18n";

function formatZone(now: Date, timeZone: string) {
  return now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone,
  });
}

function marketLabel(value: unknown): "OPEN" | "CLOSED" {
  // Exact match: "Pre-Open"/"Reopen" style labels must not read as a regular session.
  return String(value || "").trim().toUpperCase() === "OPEN" ? "OPEN" : "CLOSED";
}

/** NSE's marketState lists several segments (Capital Market, Currency, Commodity…); only the equity one matters. */
function nseCapitalMarketStatus(state: Array<{ market?: string; marketStatus?: string }> | undefined) {
  return state?.find((row) => String(row?.market || "").trim().toLowerCase() === "capital market")?.marketStatus;
}

function Dot({ tone }: { tone: "green" | "yellow" | "red" | "gray" }) {
  const cls =
    tone === "green"
      ? "text-emerald-400"
      : tone === "yellow"
        ? "text-amber-400"
        : tone === "red"
          ? "text-rose-400"
          : "text-terminal-muted";
  return <CircleDot className={`h-3.5 w-3.5 ${cls}`} fill="currentColor" />;
}

export function MarketStatusBar(_props: { tickerOverride?: string | null } = {}) {
  const t = useT();
  const language = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);
  const agentOpen = useAgentStore((st) => st.open);
  const toggleAgent = useAgentStore((st) => st.toggleOpen);
  const { data: marketStatus } = useMarketStatus();
  const unreadAlerts = useAlertsStore((s) => s.unreadCount);
  const connectionState = useQuotesStore((s) => s.connectionState);
  const { data: providersData, isLoading: providersLoading, error: providersError } = useProvidersStatus();
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  const [lagMs, setLagMs] = useState(0);
  const lagRef = useRef(performance.now());

  useEffect(() => {
    const timer = setInterval(() => {
      const nextNow = new Date();
      const currentPerf = performance.now();
      const drift = Math.max(0, currentPerf - lagRef.current - 1000);
      lagRef.current = currentPerf;
      setLagMs(Math.round(drift));
      setNow(nextNow);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const perfStats = useMemo(() => {
    const memoryApi = (performance as Performance & { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } }).memory;
    const heapMb = memoryApi?.usedJSHeapSize ? Math.round(memoryApi.usedJSHeapSize / (1024 * 1024)) : null;
    const heapPct =
      memoryApi?.usedJSHeapSize && memoryApi?.jsHeapSizeLimit
        ? Math.round((memoryApi.usedJSHeapSize / memoryApi.jsHeapSizeLimit) * 100)
        : null;
    const cpuHint = Math.min(99, Math.max(1, Math.round(lagMs / 5) + 1));
    return { heapMb, heapPct, cpuHint };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lagMs, now]);

  const marketPayload = (marketStatus ?? {}) as {
    marketState?: Array<{ market?: string; marketStatus?: string }>;
    nseStatus?: string;
    nyseStatus?: string;
    nextOpenTime?: string;
    fallbackEnabled?: boolean;
  };

  // Backend nseStatus/nyseStatus are computed from exchange hours in the exchange timezone.
  const nseOpen = marketLabel(marketPayload.nseStatus ?? nseCapitalMarketStatus(marketPayload.marketState));
  const nyseOpen = marketLabel(marketPayload.nyseStatus);
  const connectionTone =
    connectionState === "connected" ? "green" : connectionState === "connecting" ? "yellow" : "red";
  const connText =
    t(connectionState === "connected" ? "WS: CONNECTED" : connectionState === "connecting" ? "WS: DEGRADED" : "WS: OFF");

  const visibleProviders = providersData?.providers
    .filter((p) => p.configured || ["yahoo", "nse"].includes(p.id))
    .slice(0, 6) || [];

  return (
    <div className="border-t border-terminal-border bg-[#0D1117] px-3 py-0.5 text-[11px]">
      <div className="grid h-5 grid-cols-[auto_1fr_auto] items-center gap-3 text-terminal-muted">
        <div className="inline-flex items-center gap-3 ot-type-data whitespace-nowrap">
          <span><span className="text-terminal-text">IST</span> {formatZone(now, "Asia/Kolkata")}</span>
          <span><span className="text-terminal-text">ET</span> {formatZone(now, "America/New_York")}</span>
          <span><span className="text-terminal-text">UTC</span> {formatZone(now, "UTC")}</span>
        </div>

        <div className="inline-flex min-w-0 items-center justify-center gap-3 overflow-hidden whitespace-nowrap ot-type-status">
          <span className="inline-flex items-center gap-1">
            <Dot tone={nseOpen === "OPEN" ? "green" : "gray"} />
            <span>NSE: {t(nseOpen)}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Dot tone={nyseOpen === "OPEN" ? "green" : "gray"} />
            <span>NYSE: {t(nyseOpen)}</span>
          </span>
          {marketPayload.nextOpenTime ? <span className="text-terminal-muted">{t("NEXT OPEN")} {String(marketPayload.nextOpenTime)}</span> : null}
          {/* Desktop home of the agent launcher: as a floating button it covered page controls and this bar. */}
          {!agentOpen ? (
            <button
              type="button"
              onClick={toggleAgent}
              aria-label={t("Open agent console (Ctrl+J)")}
              className="hidden items-center gap-1 rounded-sm border border-terminal-accent/60 px-1.5 leading-4 text-terminal-accent transition-colors hover:bg-terminal-accent/15 md:inline-flex"
            >
              {t("AGENT")} <span className="opacity-60">⌃J</span>
            </button>
          ) : null}
        </div>

        <div className="inline-flex items-center gap-3 ot-type-data whitespace-nowrap">
          <label className="inline-flex items-center gap-1" title={t("Switch language")}>
            <Languages className="h-3.5 w-3.5 text-terminal-text" aria-hidden="true" />
            <select
              aria-label="Language / 语言"
              data-testid="footer-language"
              className="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-terminal-accent outline-none"
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value} className="bg-terminal-panel text-terminal-text">
                  {option.value === "zh" ? "中文" : "EN"}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => navigate("/equity/settings?section=providers")}
            title={t("Data providers — open Settings")}
            aria-label={t("Data providers — open Settings")}
            className="inline-flex items-center gap-1"
          >
            {providersLoading || providersError || !providersData ? (
              <>
                <Dot tone="gray" />
                <span>{t("PROVIDERS")}</span>
              </>
            ) : (
              <>
                {visibleProviders.map((p) => {
                  const tone = p.status === "ok" ? "green" : p.status === "degraded" ? "yellow" : p.status === "down" ? "red" : "gray";
                  return (
                    <span key={p.id} className="inline-flex items-center gap-0.5">
                      <Dot tone={tone} />
                      <span>{p.id.toUpperCase()}</span>
                    </span>
                  );
                })}
              </>
            )}
          </button>
          <span className="inline-flex items-center gap-1">
            <Dot tone={connectionTone} />
            <span>{connText}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Bell className="h-3.5 w-3.5" />
            <span>{unreadAlerts}</span>
          </span>
          <span className="hidden min-[1400px]:inline">{t("CPU")}~{perfStats.cpuHint}%</span>
          <span className="hidden min-[1400px]:inline">
            {t("MEM")} {perfStats.heapMb == null ? "NA" : `${perfStats.heapMb}MB${perfStats.heapPct == null ? "" : ` (${perfStats.heapPct}%)`}`}
          </span>
        </div>
      </div>
    </div>
  );
}
