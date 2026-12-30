import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  fetchNewsByTicker,
  fetchNewsSentiment,
  fetchSecurityHubEsg,
  fetchSecurityHubEstimates,
  fetchSecurityHubOwnership,
  fetchChartComparison,
  generateAdvancedReport,
} from "../api/client";
import { CatalystConvictionPanel } from "../components/dashboard/CatalystConvictionPanel";
import { PriceOverviewChart } from "../components/security/PriceOverviewChart";
import { BusinessMetricsSection } from "../components/business/BusinessMetricsSection";
import { ReverseDcfCard } from "../components/business/ReverseDcfCard";
import { ValueChainSection } from "../components/business/ValueChainSection";
import { UnderwritingTab } from "../components/underwriting/UnderwritingTab";
import { ConcallSummaries } from "../components/filings/ConcallSummaries";
import { FilingsWorkspace } from "../components/filings/FilingsWorkspace";
import { GrowthHeadwindsSummary } from "../components/filings/GrowthHeadwindsSummary";
import { GuidanceTracker } from "../components/filings/GuidanceTracker";
import { PeerKpiComparison } from "../components/peers/PeerKpiComparison";
import { ResearchNoteButton } from "../components/research/ResearchNoteButton";
import { GuidedEmptyState } from "../components/dashboard/GuidedEmptyState";
import { TradingChart } from "../components/chart/TradingChart";
import { TimeAndSales } from "../components/market/TimeAndSales";
import { InsiderStockDetail } from "../components/security/InsiderStockDetail";
import { DenseTable } from "../components/terminal/DenseTable";
import { normalizeNewsSentiment } from "../utils/newsSentiment";
import { SentimentBadge } from "../components/terminal/SentimentBadge";
import { SentimentChart } from "../components/terminal/SentimentChart";
import { TerminalBadge } from "../components/terminal/TerminalBadge";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { TerminalButton } from "../components/terminal/TerminalButton";
import { TerminalTabs, type TerminalTabItem } from "../components/terminal/TerminalTabs";
import { TerminalInput } from "../components/terminal/TerminalInput";
import { X, Search, FileText } from "lucide-react";
import { useAnalystConsensus, useFinancials, usePeerComparison, useStock, useStockHistory } from "../hooks/useStocks";
import { isExchange, countryForExchange, parseInstrument } from "../lib/instrument";
import { quickAddToFirstPortfolio } from "../shared/portfolioQuickAdd";
import { useSettingsStore } from "../store/settingsStore";
import { useStockStore } from "../store/stockStore";
import { normalizeTicker } from "../utils/ticker";
import type { ChartPoint } from "../types";
import { ProvenanceChip } from "../components/common/ProvenanceChip";
import { useT } from "../i18n";
import { formatDateTime as fmtDateTime } from "../i18n/format";

type HubTab = "overview" | "financials" | "underwrite" | "chart" | "news" | "ownership" | "estimates" | "peers" | "esg" | "tape" | "insider" | "filings";

const HUB_TABS: TerminalTabItem[] = [
  { id: "overview", label: "Overview" },
  { id: "financials", label: "Financials" },
  { id: "underwrite", label: "Underwrite" },
  { id: "chart", label: "Chart" },
  { id: "news", label: "News" },
  { id: "ownership", label: "Ownership" },
  { id: "estimates", label: "Estimates" },
  { id: "peers", label: "Peers" },
  { id: "esg", label: "ESG" },
  { id: "tape", label: "Tape" },
  { id: "insider", label: "Insider" },
  { id: "filings", label: "Filings" },
];

function MiniRangeBar({ low, high, current }: { low: number | null; high: number | null; current: number | null }) {
  if (low == null || high == null || current == null || !Number.isFinite(low + high + current) || high <= low) {
    return <div className="h-2 rounded bg-terminal-panel" />;
  }
  const pct = Math.max(0, Math.min(100, ((current - low) / (high - low)) * 100));
  return (
    <div className="relative h-2 rounded bg-[#1A2332]">
      <div className="absolute inset-y-0 left-0 rounded bg-[#FF6B00]/20" style={{ width: `${pct}%` }} />
      <div className="absolute top-[-3px] h-3 w-[2px] bg-[#FF6B00]" style={{ left: `${pct}%` }} />
    </div>
  );
}

function MetricCell({ label, value, accent = false, hint }: { label: string; value: string; accent?: boolean; hint?: string }) {
  // "-" from fmtNum/fmtPct, or a composite like "- - -" for a range with no data.
  const t = useT();
  const isBlank = /^[-\s\u2014]*$/.test(value);
  return (
    <div className="rounded-sm border border-terminal-border bg-terminal-panel px-2 py-1">
      <div className="ot-type-label text-terminal-muted">{label === "Open price" ? (t(label) === label ? "Open" : t(label)) : t(label)}</div>
      <div className={`mt-1 ${isBlank ? "text-terminal-muted" : accent ? "text-terminal-accent" : "text-terminal-text"} ot-type-data text-xs`} title={hint ? t(hint) : isBlank ? t("Not provided by current data source") : undefined}>
        {isBlank ? "\u2014" : value}
      </div>
    </div>
  );
}

// Number(null) and Number("") are 0, which would render missing data as a real zero.
function toNum(v: unknown) {
  return v == null || v === "" ? NaN : Number(v);
}

// 1.03T / 2.44M / 412.5K: large magnitudes are unreadable as 13-digit integers.
function fmtCompact(v: unknown) {
  const n = toNum(v);
  if (!Number.isFinite(n)) return "-";
  return n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
}

/** Snapshot ratios already arrive in percent (47.7 = 47.7%). */
function fmtPctValue(v: unknown) {
  const n = toNum(v);
  return Number.isFinite(n) ? `${n.toFixed(1)}%` : "-";
}

function fmtNum(v: unknown) {
  const n = toNum(v);
  if (!Number.isFinite(n)) return "-";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function fmtPct(v: unknown) {
  const n = toNum(v);
  if (!Number.isFinite(n)) return "-";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

// Map a metric label coming back from the financials API onto the field key the
// financials tables read. The API returns a transposed matrix — one row per
// metric, keyed by fiscal-period date — so it must be pivoted into one row per
// period before the DenseTable columns (revenue / netIncome / eps / …) resolve.
const STATEMENT_METRIC_FIELD: Record<string, string> = {
  "revenue": "revenue",
  "total revenue": "revenue",
  "cost of revenue": "costOfRevenue",
  "gross profit": "grossProfit",
  "operating income": "operatingIncome",
  "ebitda": "ebitda",
  "net income": "netIncome",
  "eps": "eps",
  "diluted eps": "eps",
};

function normalizeStatementRows(statement: Record<string, unknown>): Array<Record<string, unknown>> {
  const rows = ((statement as { rows?: unknown }).rows ||
    (statement as { income_statement?: unknown }).income_statement ||
    (statement as { statements?: unknown }).statements ||
    []) as Array<Record<string, unknown>>;
  if (!Array.isArray(rows) || rows.length === 0) return [];
  // Already period-shaped (one row per period with named fields): use as-is.
  if (!("metric" in rows[0])) return rows;
  // Transposed (one row per metric, keyed by period date): pivot to periods.
  const dates = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) if (key !== "metric") dates.add(key);
  }
  const sorted = Array.from(dates).sort().reverse();
  return sorted.map((date) => {
    const out: Record<string, unknown> = { date };
    for (const row of rows) {
      const field = STATEMENT_METRIC_FIELD[String(row.metric ?? "").trim().toLowerCase()];
      if (field && row[date] != null) out[field] = row[date];
    }
    return out;
  });
}

export function SecurityHubPage() {
  const t = useT();
  const [reportStatus, setReportStatus] = useState<{ kind: "busy" | "error"; message?: string } | null>(null);
  const navigate = useNavigate();
  const { ticker: tickerParam } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const selectedCountry = useSettingsStore((s) => s.selectedCountry);
  const storeTicker = useStockStore((s) => s.ticker);
  const setTicker = useStockStore((s) => s.setTicker);
  const loadTicker = useStockStore((s) => s.load);
  const rawTicker = (tickerParam || searchParams.get("ticker") || storeTicker || "RELIANCE").toUpperCase();
  // "NSE:CCL" / "CCL.NS" name the listing explicitly. The raw string used to be used as the ticker, so
  // NSE:CCL rendered as an unknown NASDAQ security, and a bare "CCL" stayed on whatever market was
  // selected (Carnival on NYSE rather than CCL Products on NSE).
  const parsedInstrument = useMemo(() => parseInstrument(rawTicker), [rawTicker]);
  const activeTicker = parsedInstrument.symbol || rawTicker;
  const setSelectedMarket = useSettingsStore((s) => s.setSelectedMarket);
  const setSelectedCountry = useSettingsStore((s) => s.setSelectedCountry);
  // The explicit exchange wins (kept in the URL so the link stays shareable).
  useEffect(() => {
    const ex = parsedInstrument.exchange;
    if (!ex) return;
    if (ex !== selectedMarket) {
      const country = countryForExchange(ex);
      if (country !== selectedCountry) setSelectedCountry(country);
      setSelectedMarket(ex);
    }
  }, [parsedInstrument.exchange, selectedMarket, selectedCountry, setSelectedMarket, setSelectedCountry]);
  const tabFromUrl = (searchParams.get("tab") || "overview").toLowerCase() as HubTab;
  const tab = HUB_TABS.some((item) => item.id === tabFromUrl) ? tabFromUrl : "overview";
  const [newsSelectedIndex, setNewsSelectedIndex] = useState(0);
  const [compareSymbols, setCompareSymbols] = useState<string[]>(() => {
    const comp = searchParams.get("compare");
    if (!comp) return [];
    return comp.split(",").filter(Boolean).map(s => s.trim().toUpperCase());
  });
  const [compareInput, setCompareInput] = useState("");

  useEffect(() => {
    setTicker(activeTicker);
    void loadTicker();
  }, [activeTicker, loadTicker, setTicker]);

  const compareQuery = useQuery({
    queryKey: ["security-hub", "compare", activeTicker, compareSymbols.join(",")],
    queryFn: () => fetchChartComparison([activeTicker, ...compareSymbols], "1y", "1d"),
    enabled: tab === "chart" && compareSymbols.length > 0,
    staleTime: 60_000,
  });

  const comparisonSeriesData = useMemo(() => {
    if (!compareQuery.data || !compareQuery.data.dates) return [];
    const { dates, series } = compareQuery.data;
    const res: Array<{ symbol: string; data: ChartPoint[]; color?: string }> = [];
    const palette = ["#FF6B00", "#2196F3", "#00C853", "#FF1744", "#FFA726", "#9C27B0"];

    // Series keys should match what we sent
    [activeTicker, ...compareSymbols].forEach((sym, idx) => {
      const vals = series[sym];
      if (!vals) return;
      const data = dates.map((d, i) => {
        return {
          t: new Date(d).getTime() / 1000,
          c: vals[i],
          o: vals[i],
          h: vals[i],
          l: vals[i],
          v: 0
        };
      });
      res.push({
        symbol: sym,
        data,
        color: palette[idx % palette.length]
      });
    });
    return res;
  }, [compareQuery.data, activeTicker, compareSymbols]);

  const stockQuery = useStock(activeTicker);

  // Market follows the symbol: a snapshot that resolves to a different exchange
  // re-points the global market/country so every other panel agrees with the header.
  const setInstrument = useStockStore((s) => s.setInstrument);
  const queryClient = useQueryClient();
  useEffect(() => {
    const ex = stockQuery.data?.exchange;
    if (!isExchange(ex)) return;
    // A snapshot fetched before an explicit exchange applied (e.g. CCL under NYSE = Carnival) must not
    // drag the market away from the listing the URL asked for.
    if (parsedInstrument.exchange && ex !== parsedInstrument.exchange) return;
    setInstrument({ symbol: activeTicker, exchange: ex });
    if (ex !== selectedMarket) {
      // Seed the snapshot under the resolved market so the header doesn't drop back to "Loading" while
      // useStock refetches the same symbol under its new query key.
      queryClient.setQueryData(["quote", ex, normalizeTicker(activeTicker), "equity"], stockQuery.data);
      const country = countryForExchange(ex);
      if (country !== selectedCountry) setSelectedCountry(country);
      setSelectedMarket(ex);
    }
  }, [stockQuery.data, activeTicker, parsedInstrument.exchange, selectedMarket, selectedCountry, setSelectedMarket, setSelectedCountry, setInstrument, queryClient]);

  const historyQuery = useStockHistory(activeTicker, "6mo", "1d");
  const annualFinancialsQuery = useFinancials(activeTicker, "annual");
  const quarterlyFinancialsQuery = useFinancials(activeTicker, "quarterly");
  const peersQuery = usePeerComparison(activeTicker);
  const analystConsensusQuery = useAnalystConsensus(activeTicker);
  const tickerNewsQuery = useQuery({
    queryKey: ["security-hub", "news", selectedMarket, activeTicker],
    queryFn: () => fetchNewsByTicker(activeTicker, 20, selectedMarket),
    enabled: tab === "news",
    staleTime: 30_000,
  });
  const tickerSentimentQuery = useQuery({
    queryKey: ["security-hub", "news-sentiment", selectedMarket, activeTicker],
    queryFn: () => fetchNewsSentiment(activeTicker, 30, selectedMarket),
    enabled: tab === "news" || tab === "overview",
    staleTime: 60_000,
  });
  const ownershipQuery = useQuery({
    queryKey: ["security-hub", "ownership", activeTicker],
    queryFn: () => fetchSecurityHubOwnership(activeTicker, 25),
    enabled: tab === "ownership",
    staleTime: 60_000,
  });
  const estimatesQuery = useQuery({
    queryKey: ["security-hub", "estimates", activeTicker],
    queryFn: () => fetchSecurityHubEstimates(activeTicker, 24),
    enabled: tab === "estimates",
    staleTime: 60_000,
  });
  const esgQuery = useQuery({
    queryKey: ["security-hub", "esg", activeTicker],
    queryFn: () => fetchSecurityHubEsg(activeTicker, 10),
    enabled: tab === "esg",
    staleTime: 5 * 60_000,
  });

  const stock = (stockQuery.data ?? {}) as Record<string, unknown>;
  const histData = ((historyQuery.data as { data?: ChartPoint[] } | undefined)?.data ?? []) as ChartPoint[];
  const analyst = (analystConsensusQuery.data ?? {}) as Record<string, unknown>;
  const annual = (annualFinancialsQuery.data ?? {}) as Record<string, unknown>;
  const quarterly = (quarterlyFinancialsQuery.data ?? {}) as Record<string, unknown>;
  const peerPayload = (peersQuery.data ?? {}) as { peers?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> };
  const peerRows = (peerPayload.peers || peerPayload.items || []) as Array<Record<string, unknown>>;
  const ownershipPayload = (ownershipQuery.data ?? {}) as Record<string, unknown>;
  const rawShareholding = (ownershipPayload.shareholding ?? {}) as Record<string, unknown>;
  const ownershipUnavailable = rawShareholding.percentages_available === false || !rawShareholding.source || ["fallback", "fmp"].includes(String(rawShareholding.source));
  const ownershipShareholding = ownershipUnavailable ? {} : rawShareholding;
  const institutionalHolders = ((ownershipPayload.institutional_holders ?? []) as Array<Record<string, unknown>>).slice(0, 25);
  const insiderRows = ((ownershipPayload.insider_transactions ?? []) as Array<Record<string, unknown>>).slice(0, 25);
  const estimatesPayload = (estimatesQuery.data ?? {}) as Record<string, unknown>;
  const analystEstimateRows = ((estimatesPayload.analyst_estimates ?? []) as Array<Record<string, unknown>>).slice(0, 24);
  const recommendationRows = ((estimatesPayload.recommendation_trends ?? []) as Array<Record<string, unknown>>).slice(0, 12);
  const priceTarget = (estimatesPayload.price_target ?? {}) as Record<string, unknown>;
  const esgPayload = (esgQuery.data ?? {}) as Record<string, unknown>;
  const esgLatest = (esgPayload.latest ?? {}) as Record<string, unknown>;
  const esgHistory = ((esgPayload.history ?? []) as Array<Record<string, unknown>>).slice(0, 20);
  const ownershipLoading = ownershipQuery.isLoading;
  const estimatesLoading = estimatesQuery.isLoading;
  const esgLoading = esgQuery.isLoading;
  const ownershipError = ownershipQuery.error instanceof Error ? ownershipQuery.error.message : null;
  const estimatesError = estimatesQuery.error instanceof Error ? estimatesQuery.error.message : null;
  const esgError = esgQuery.error instanceof Error ? esgQuery.error.message : null;

  useEffect(() => {
    if (tab !== "news") return;
    const maxIndex = Math.max(0, (tickerNewsQuery.data?.length ?? 0) - 1);
    setNewsSelectedIndex((v) => Math.max(0, Math.min(v, maxIndex)));
  }, [tab, tickerNewsQuery.data?.length]);

  const currentPrice = toNum(stock.current_price);
  const week52Low = toNum(stock.low_52w ?? stock["52w_low"] ?? stock.low_52_week);
  const week52High = toNum(stock.high_52w ?? stock["52w_high"] ?? stock.high_52_week);
  const marketCap = stock.market_cap ?? stock.mcap;
  const peRatio = stock.pe ?? stock.pe_ratio;
  const dividendYield = toNum(stock.div_yield_pct ?? stock.dividend_yield);
  const logoUrl = String(stock.logo || stock.image || stock.logo_url || stock.company_logo || "").trim();

  const hubTabs = useMemo(() => HUB_TABS.map((item) => ({ ...item, label: t(item.label) })), [t]);
  const financialRows = useMemo(() => normalizeStatementRows(annual).slice(0, 12), [annual]);
  const quarterlyRows = useMemo(() => normalizeStatementRows(quarterly).slice(0, 16), [quarterly]);

  return (
    <div className="h-full min-h-0 overflow-auto p-2">
      <div className="grid gap-2">
        <div className="rounded-sm border border-terminal-border bg-terminal-panel px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={`${activeTicker} logo`}
                    className="h-6 w-6 rounded-sm border border-terminal-border bg-terminal-bg object-contain"
                    loading="lazy"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                ) : null}
                <span className="ot-type-heading-lg text-terminal-text">{activeTicker}</span>
                {/* Don't guess the exchange from the desk market while the symbol is still resolving (RELIANCE on a US desk is NSE). */}
                <TerminalBadge variant="accent">{String(stock.exchange || (stockQuery.isPending ? t("RESOLVING…") : selectedMarket))}</TerminalBadge>
                <TerminalBadge variant="neutral">{String(stock.sector || (stockQuery.isPending ? "—" : t("UNKNOWN")))}</TerminalBadge>
                {tickerSentimentQuery.data ? (
                  <SentimentBadge
                    label={tickerSentimentQuery.data.overall_label}
                    score={tickerSentimentQuery.data.average_score}
                    confidence={Math.abs(Number(tickerSentimentQuery.data.average_score || 0))}
                  />
                ) : null}
              </div>
              <div className="mt-1 text-sm text-terminal-muted">{String(stock.company_name || stock.name || t("Security Hub"))}</div>
            </div>
            <div className="grid min-w-[280px] grid-cols-3 gap-2">
              <MetricCell label="Last" value={fmtNum(currentPrice)} accent />
              <MetricCell label="Change %" value={fmtPct(stock.change_pct)} />
              <MetricCell label="Volume" value={fmtCompact(stock.volume)} />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <TerminalTabs
              items={hubTabs}
              value={tab}
              onChange={(id) => {
                const next = new URLSearchParams(searchParams);
                next.set("tab", id);
                setSearchParams(next, { replace: true });
              }}
              variant="accent"
            />
            <TerminalButton
              size="sm"
              variant="default"
              leftIcon={<FileText size={14} />}
              loading={reportStatus?.kind === "busy"}
              disabled={reportStatus?.kind === "busy"}
              onClick={async () => {
                setReportStatus({ kind: "busy" });
                try {
                  const blob = await generateAdvancedReport("stock", { ticker: activeTicker });
                  const url = window.URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `Report_${activeTicker}.pdf`;
                  a.click();
                  window.URL.revokeObjectURL(url);
                  setReportStatus(null);
                } catch (e) {
                  setReportStatus({ kind: "error", message: e instanceof Error ? e.message : undefined });
                }
              }}
            >
              {t("EXPORT REPORT")}
            </TerminalButton>
            <ResearchNoteButton symbol={activeTicker} market={selectedMarket} />
          </div>
          {reportStatus?.kind === "error" ? (
            <div role="alert" className="mt-2 flex items-center justify-between gap-2 rounded-sm border border-terminal-neg bg-terminal-neg/10 px-2 py-1 text-xs text-terminal-neg">
              <span>{t("Report export failed: {error}", { error: reportStatus.message || t("Unknown error") })}</span>
              <button type="button" className="text-terminal-muted hover:text-terminal-text" aria-label={t("Dismiss")} onClick={() => setReportStatus(null)}>
                <X size={12} />
              </button>
            </div>
          ) : null}
        </div>

        {tab === "overview" ? (
          <div className="grid grid-cols-1 gap-2 xl:grid-cols-[1.2fr_1fr]">
            <TerminalPanel title={t("Overview")} subtitle={t("DES-style snapshot")} actions={<ProvenanceChip provenance={stockQuery.data?.provenance ?? undefined} />} bodyClassName="grid gap-2">
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <MetricCell label="Market Cap" value={fmtCompact(marketCap)} hint="Requires FMP or Yahoo summary data" />
                <MetricCell label="P/E" value={fmtNum(peRatio)} hint="Requires FMP or Yahoo summary data" />
                <MetricCell label="Div Yield" value={Number.isFinite(dividendYield) ? `${dividendYield.toFixed(2)}%` : "-"} hint="Requires FMP or Yahoo summary data" />
                <MetricCell label="52W Range" value={`${fmtNum(week52Low)} - ${fmtNum(week52High)}`} />
              </div>
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_auto_auto_auto]">
                <div>
                  <div className="mb-1 ot-type-label text-terminal-muted">{t("52-Week Position")}</div>
                  <MiniRangeBar low={Number.isFinite(week52Low) ? week52Low : null} high={Number.isFinite(week52High) ? week52High : null} current={Number.isFinite(currentPrice) ? currentPrice : null} />
                </div>
                <MetricCell label="Open price" value={fmtNum(stock.open)} />
                <MetricCell label="High" value={fmtNum(stock.day_high ?? stock.high)} />
                <MetricCell label="Low" value={fmtNum(stock.day_low ?? stock.low)} />
              </div>
              {/* Key ratios: the panel stretches to the price chart's height, which left a block of dead space here. */}
              <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
                <MetricCell label="P/B" value={fmtNum(stock.pb_calc ?? stock.pb_ratio)} />
                <MetricCell label="EV/EBITDA" value={fmtNum(stock.ev_ebitda)} />
                <MetricCell label="ROE" value={fmtPctValue(stock.roe_pct)} />
                <MetricCell label="Net Margin" value={fmtPctValue(stock.net_margin_pct)} />
                <MetricCell label="Rev Growth" value={fmtPctValue(stock.rev_growth_pct)} />
                <MetricCell label="EPS Growth" value={fmtPctValue(stock.eps_growth_pct)} />
              </div>
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                <div className="rounded-sm border border-terminal-border bg-terminal-bg p-2">
                  <div className="mb-1 ot-type-label text-terminal-muted">{t("Analyst Consensus")}</div>
                  {!analyst.consensus && !(Number(analyst.buy_pct) || Number(analyst.hold_pct) || Number(analyst.sell_pct)) ? (
                    <div className="text-xs text-terminal-muted">{t("No analyst ratings from the current data source.")}</div>
                  ) : (
                  <div className="flex items-center gap-2">
                    <div className="relative h-3 flex-1 rounded bg-[#1A2332]">
                      <div className="absolute inset-y-0 left-0 bg-emerald-500/35" style={{ width: `${Math.min(100, Math.max(0, Number(analyst.buy_pct) || 0))}%` }} />
                      <div className="absolute inset-y-0 bg-amber-500/35" style={{ left: `${Math.min(100, Math.max(0, Number(analyst.buy_pct) || 0))}%`, width: `${Math.min(100, Math.max(0, Number(analyst.hold_pct) || 0))}%` }} />
                      <div className="absolute inset-y-0 bg-rose-500/35" style={{ left: `${Math.min(100, Math.max(0, (Number(analyst.buy_pct) || 0) + (Number(analyst.hold_pct) || 0)))}%`, width: `${Math.min(100, Math.max(0, Number(analyst.sell_pct) || 0))}%` }} />
                    </div>
                    <TerminalBadge variant="neutral">{String(analyst.consensus || "N/A")}</TerminalBadge>
                  </div>
                  )}
                </div>
                <div className="rounded-sm border border-terminal-border bg-terminal-bg p-2">
                  <div className="mb-1 ot-type-label text-terminal-muted">{t("Classification")}</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><span className="text-terminal-muted">{t("Sector:")}</span> <span>{String(stock.sector || "-")}</span></div>
                    <div><span className="text-terminal-muted">{t("Industry:")}</span> <span>{String(stock.industry || "-")}</span></div>
                    <div><span className="text-terminal-muted">{t("Country:")}</span> <span>{String(stock.country || stock.country_code || "-")}</span></div>
                    <div><span className="text-terminal-muted">{t("Currency:")}</span> <span>{String(stock.currency || (stock.classification as Record<string, unknown> | undefined)?.currency || "-")}</span></div>
                  </div>
                </div>
              </div>
            </TerminalPanel>

            <TerminalPanel title={t("Price")} subtitle={t("Hover the chart for any day's close")} bodyClassName="space-y-2">
              <PriceOverviewChart symbol={activeTicker} />
              <div className="grid grid-cols-3 gap-2 text-xs">
                <MetricCell label="Prev Close" value={fmtNum(stock.previous_close)} />
                <MetricCell label="Avg Volume (30d)" value={fmtCompact(stock.avg_volume)} />
                <MetricCell label="Beta" value={fmtNum(stock.beta)} />
              </div>
            </TerminalPanel>

          </div>
        ) : null}

        {tab === "financials" ? (
          <div className="grid gap-2">
            <TerminalPanel
              title={t("Financials")}
              subtitle={t("Annual ({years}Y) + Quarterly ({quarters}Q) — as reported by the provider", { years: financialRows.length, quarters: quarterlyRows.length })}
            >
              <div className="grid gap-3">
                {(() => {
                  // Flag quarters the provider skipped (e.g. 2025-06-30 → 2025-12-31) instead of silently hiding the hole.
                  const dates = quarterlyRows.map((r) => String(r.date || r.fiscalDateEnding || "")).filter(Boolean).sort();
                  const gaps: string[] = [];
                  for (let i = 1; i < dates.length; i += 1) {
                    const prev = new Date(`${dates[i - 1]}T00:00:00Z`);
                    const cur = new Date(`${dates[i]}T00:00:00Z`);
                    const months = (cur.getUTCFullYear() - prev.getUTCFullYear()) * 12 + cur.getUTCMonth() - prev.getUTCMonth();
                    for (let m = 3; m < months; m += 3) {
                      const missing = new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + m + 1, 0));
                      gaps.push(missing.toISOString().slice(0, 10));
                    }
                  }
                  return gaps.length ? (
                    <div className="text-[11px] text-terminal-warn" data-testid="financials-quarter-gaps">
                      {t(gaps.length > 1 ? "Provider has no data for quarters ending {dates}." : "Provider has no data for quarter ending {dates}.", { dates: gaps.join(", ") })}
                    </div>
                  ) : null;
                })()}
                <DenseTable
                  id={`sec-hub-fin-annual-${activeTicker}`}
                  rows={financialRows}
                  columns={[
                    { key: "date", title: t("Period"), type: "text", frozen: true, width: 150, sortable: true, getValue: (r) => r.date || r.fiscalDateEnding || r.period },
                    { key: "revenue", title: t("Revenue"), type: "large-number", align: "right", width: 150, sortable: true, getValue: (r) => r.revenue || r.totalRevenue },
                    { key: "netIncome", title: t("Net Income"), type: "large-number", align: "right", width: 170, sortable: true, getValue: (r) => r.netIncome || r.net_income },
                    { key: "eps", title: t("EPS"), type: "number", align: "right", width: 120, sortable: true, getValue: (r) => r.eps || r.epsDiluted },
                  ]}
                  rowKey={(row, idx) => `${String(row.date || row.fiscalDateEnding || idx)}`}
                  height={300}
                />
                <DenseTable
                  id={`sec-hub-fin-quarter-${activeTicker}`}
                  rows={quarterlyRows}
                  columns={[
                    { key: "date", title: t("Quarter"), type: "text", frozen: true, width: 150, sortable: true, getValue: (r) => r.date || r.fiscalDateEnding || r.period },
                    { key: "revenue", title: t("Revenue"), type: "large-number", align: "right", width: 150, sortable: true, getValue: (r) => r.revenue || r.totalRevenue },
                    { key: "operatingIncome", title: t("Operating Income"), type: "large-number", align: "right", width: 210, sortable: true, getValue: (r) => r.operatingIncome ?? r.ebitda },
                    { key: "netIncome", title: t("Net Income"), type: "large-number", align: "right", width: 170, sortable: true, getValue: (r) => r.netIncome || r.net_income },
                  ]}
                  rowKey={(row, idx) => `q-${String(row.date || row.fiscalDateEnding || idx)}`}
                  height={320}
                />
              </div>
            </TerminalPanel>
          </div>
        ) : null}

        {tab === "chart" ? (
          <TerminalPanel
            title={t("Chart")}
            subtitle={t("Security price history")}
            actions={
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1">
                  {compareSymbols.map(sym => (
                    <div key={sym} className="flex items-center gap-1 rounded bg-terminal-accent/20 px-2 py-0.5 text-[10px] text-terminal-accent">
                      {sym}
                      <button onClick={() => setCompareSymbols(p => p.filter(s => s !== sym))} className="hover:text-white"><X size={10} /></button>
                    </div>
                  ))}
                </div>
                {compareSymbols.length < 5 && (
                  <form onSubmit={(e) => { e.preventDefault(); const val = compareInput.trim().toUpperCase(); if (val && !compareSymbols.includes(val)) { setCompareSymbols(p => [...p, val]); } setCompareInput(""); }} className="flex items-center gap-1">
                    <input
                      className="w-24 rounded border border-terminal-border bg-terminal-bg px-2 py-0.5 text-[10px] outline-none placeholder:text-terminal-muted focus:border-terminal-accent"
                      placeholder={t("+ Compare")}
                      value={compareInput}
                      onChange={(e) => setCompareInput(e.target.value)}
                    />
                  </form>
                )}
              </div>
            }
          >
            <div className="grid gap-2">
              <div className="h-[520px]">
                <TradingChart
                  ticker={activeTicker}
                  data={compareSymbols.length > 0 ? (comparisonSeriesData.find(s => s.symbol === activeTicker)?.data || histData) : histData}
                  mode="candles"
                  timeframe="1D"
                  panelId={`security-hub-chart-${activeTicker}`}
                  crosshairSyncGroupId="security-hub"
                  comparisonSeries={compareSymbols.length > 0 ? comparisonSeriesData.filter(s => s.symbol !== activeTicker) : []}
                  onAddToPortfolio={(symbol, priceHint) => {
                    void quickAddToFirstPortfolio(symbol, priceHint, "Added from Security Hub chart");
                  }}
                />
              </div>
            </div>
          </TerminalPanel>
        ) : null}

        {tab === "news" ? (
          <TerminalPanel title={t("News")} subtitle={t("Ticker-specific news ({ticker})", { ticker: activeTicker })}>
            <div className="mb-2">
              <SentimentChart data={(tickerSentimentQuery.data?.daily_sentiment ?? []) as Array<{ date: string; avg_score: number; count?: number }>} height={140} />
            </div>
            <div
              className="max-h-[360px] overflow-auto"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key.toLowerCase() === "j") {
                  event.preventDefault();
                  setNewsSelectedIndex((v) => Math.min((tickerNewsQuery.data?.length ?? 1) - 1, v + 1));
                } else if (event.key.toLowerCase() === "k") {
                  event.preventDefault();
                  setNewsSelectedIndex((v) => Math.max(0, v - 1));
                }
              }}
            >
              {(tickerNewsQuery.data ?? []).length ? (
                <div className="grid gap-1">
                  {(tickerNewsQuery.data ?? []).map((item, idx) => (
                    (() => {
                      const sentiment = normalizeNewsSentiment(item as Record<string, unknown>);
                      const publishedAt = typeof item.published_at === "string" ? item.published_at : "";
                      return (
                    <a
                      key={`${item.id}-${item.published_at}`}
                      href={/^https?:\/\//i.test(String(item.url || "")) ? item.url : undefined}
                      target="_blank"
                      rel="noreferrer"
                      className={`grid gap-1 rounded-sm border px-2 py-2 hover:border-terminal-accent ${idx === newsSelectedIndex ? "border-terminal-accent bg-terminal-accent/10" : "border-terminal-border bg-terminal-bg"}`}
                    >
                      <div className="flex items-center gap-2">
                        <TerminalBadge variant="neutral">{String(item.source || "NEWS")}</TerminalBadge>
                        {sentiment ? (
                          <SentimentBadge
                            label={sentiment.label}
                            score={sentiment.score}
                            confidence={sentiment.confidence}
                          />
                        ) : null}
                        <span className="text-[11px] text-terminal-muted">{publishedAt ? fmtDateTime(new Date(publishedAt)) : "N/A"}</span>
                      </div>
                      <div className="text-sm text-terminal-text">{item.title}</div>
                    </a>
                      );
                    })()
                  ))}
                </div>
              ) : (
                <GuidedEmptyState
                  title={tickerNewsQuery.isLoading ? t("Loading news") : tickerNewsQuery.error ? t("News feed degraded") : t("No ticker news yet")}
                  message={t("Create an alert or use the screener to put this symbol into an active research workflow.")}
                  icon="NEWS"
                  actions={[
                    { label: t("Alerts"), href: "/equity/alerts" },
                    { label: t("Screener"), href: "/equity/screener" },
                  ]}
                />
              )}
            </div>
          </TerminalPanel>
        ) : null}

        {tab === "ownership" ? (
          <TerminalPanel title={t("Ownership")} subtitle={t("Institutional holders + insider transactions")}>
            {ownershipLoading ? (
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-3 text-xs text-terminal-muted">{t("Loading ownership data...")}</div>
            ) : ownershipError ? (
              <div className="rounded border border-rose-500/50 bg-rose-500/10 px-2 py-3 text-xs text-rose-300">{t("Ownership data unavailable: {error}", { error: ownershipError })}</div>
            ) : (
            <div className="grid gap-2">
              {ownershipUnavailable ? <p role="status" className="text-xs text-terminal-muted">{t("Shareholding percentages are unavailable from the current provider. Holder records below are shown separately.")}</p> : null}
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <MetricCell label="Promoter %" value={fmtNum(ownershipShareholding.promoter_holding)} />
                <MetricCell label="FII %" value={fmtNum(ownershipShareholding.fii_holding)} />
                <MetricCell label="DII %" value={fmtNum(ownershipShareholding.dii_holding)} />
                <MetricCell label="Public %" value={fmtNum(ownershipShareholding.public_holding)} />
              </div>
              <DenseTable
                id={`sec-hub-ownership-inst-${activeTicker}`}
                rows={institutionalHolders}
                columns={[
                  { key: "holder", title: t("Holder"), type: "text", frozen: true, width: 260, sortable: true, getValue: (r) => r.holder || r.holderName || r.investorName },
                  { key: "shares", title: t("Shares"), type: "volume", align: "right", sortable: true, getValue: (r) => r.shares || r.sharesNumber || r.position },
                  { key: "change", title: t("Change"), type: "number", align: "right", sortable: true, getValue: (r) => r.change || r.changeInShares },
                  { key: "date", title: t("Reported"), type: "text", width: 140, sortable: true, getValue: (r) => r.date_reported || r.reportDate || r.dateReported },
                ]}
                rowKey={(row, idx) => String(row.holder || row.holderName || idx)}
                height={280}
              />
              <DenseTable
                id={`sec-hub-ownership-insider-${activeTicker}`}
                rows={insiderRows}
                columns={[
                  { key: "name", title: t("Insider"), type: "text", frozen: true, width: 220, sortable: true, getValue: (r) => r.name || r.insiderName || r.shareholder },
                  { key: "transactionDate", title: t("Date"), type: "text", width: 130, sortable: true, getValue: (r) => r.transactionDate || r.filingDate },
                  { key: "transactionCode", title: t("Type"), type: "text", width: 90, sortable: true, getValue: (r) => r.transactionCode || r.transactionType },
                  { key: "change", title: t("Change"), type: "volume", align: "right", sortable: true, getValue: (r) => r.change || r.share },
                  { key: "price", title: t("Price"), type: "currency", align: "right", sortable: true, getValue: (r) => r.transactionPrice || r.price },
                ]}
                rowKey={(row, idx) => `ins-${String(row.name || row.insiderName || idx)}-${String(row.transactionDate || row.filingDate || idx)}`}
                height={260}
              />
            </div>
            )}
          </TerminalPanel>
        ) : null}

        {tab === "estimates" ? (
          <TerminalPanel title={t("Estimates")} subtitle={t("Analyst estimates + targets")}>
            {estimatesLoading ? (
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-3 text-xs text-terminal-muted">{t("Loading estimates...")}</div>
            ) : estimatesError ? (
              <div className="rounded border border-rose-500/50 bg-rose-500/10 px-2 py-3 text-xs text-rose-300">{t("Estimates unavailable: {error}", { error: estimatesError })}</div>
            ) : (
            <div className="grid gap-2 lg:grid-cols-2">
              <div className="rounded-sm border border-terminal-border bg-terminal-bg p-2">
                <div className="mb-1 ot-type-label text-terminal-muted">{t("Consensus Snapshot")}</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <MetricCell label="Consensus" value={String(analyst.consensus || "N/A")} />
                  <MetricCell label="Target Px" value={fmtNum(priceTarget.targetMean ?? priceTarget.targetMedian ?? analyst.target_price ?? analyst.price_target)} />
                  <MetricCell label="Buy %" value={fmtPct(analyst.buy_pct)} />
                  <MetricCell label="Hold %" value={fmtPct(analyst.hold_pct)} />
                </div>
              </div>
              <DenseTable
                id={`sec-hub-est-rec-${activeTicker}`}
                rows={recommendationRows}
                columns={[
                  { key: "period", title: t("Period"), type: "text", frozen: true, width: 120, sortable: true, getValue: (r) => r.period },
                  { key: "buy", title: t("Buy"), type: "number", align: "right", sortable: true, getValue: (r) => r.buy || r.strongBuy },
                  { key: "hold", title: t("Hold"), type: "number", align: "right", sortable: true, getValue: (r) => r.hold },
                  { key: "sell", title: t("Sell"), type: "number", align: "right", sortable: true, getValue: (r) => r.sell || r.strongSell },
                ]}
                rowKey={(row, idx) => `rec-${String(row.period || idx)}`}
                height={180}
              />
              <div className="lg:col-span-2">
                <DenseTable
                  id={`sec-hub-est-fmp-${activeTicker}`}
                  rows={analystEstimateRows}
                  columns={[
                    { key: "date", title: t("Date"), type: "text", frozen: true, width: 130, sortable: true, getValue: (r) => r.date || r.period },
                    { key: "estimatedRevenueAvg", title: t("Rev Est Avg"), type: "large-number", align: "right", sortable: true, getValue: (r) => r.estimatedRevenueAvg || r.revenueAvgEstimate },
                    { key: "estimatedEpsAvg", title: t("EPS Est Avg"), type: "number", align: "right", sortable: true, getValue: (r) => r.estimatedEpsAvg || r.epsAvgEstimate },
                    { key: "numberAnalystEstimatedRevenue", title: t("Analysts Rev"), type: "number", align: "right", sortable: true, getValue: (r) => r.numberAnalystEstimatedRevenue || r.numberAnalysts },
                    { key: "numberAnalystsEstimatedEps", title: t("Analysts EPS"), type: "number", align: "right", sortable: true, getValue: (r) => r.numberAnalystsEstimatedEps || r.numberAnalysts },
                  ]}
                  rowKey={(row, idx) => `fmp-est-${String(row.date || row.period || idx)}`}
                  height={260}
                />
              </div>
            </div>
            )}
          </TerminalPanel>
        ) : null}

        {tab === "peers" ? (
          <TerminalPanel title={t("Peers")} subtitle={t("Comparable companies")}>
            <DenseTable
              id={`sec-hub-peers-${activeTicker}`}
              rows={peerRows}
              columns={[
                { key: "symbol", title: t("Symbol"), type: "text", frozen: true, width: 110, sortable: true, getValue: (r) => r.symbol || r.ticker },
                { key: "name", title: t("Name"), type: "text", width: 220, sortable: true, getValue: (r) => r.name || r.company_name },
                { key: "marketCap", title: t("Mkt Cap"), type: "large-number", align: "right", sortable: true, getValue: (r) => r.market_cap || r.mcap },
                { key: "pe", title: t("P/E"), type: "number", align: "right", sortable: true, getValue: (r) => r.pe || r.pe_ratio },
                { key: "chgPct", title: t("Chg%"), type: "percent", align: "right", sortable: true, getValue: (r) => r.change_pct },
              ]}
              rowKey={(row, idx) => String(row.symbol || row.ticker || idx)}
              height={420}
              onRowOpenInChart={(row) => {
                const symbol = String((row as Record<string, unknown>).symbol || (row as Record<string, unknown>).ticker || "").toUpperCase();
                if (!symbol) return;
                setTicker(symbol);
                void loadTicker();
              }}
            />
          </TerminalPanel>
        ) : null}

        {tab === "esg" ? (
          <TerminalPanel title={t("ESG")} subtitle={t("ESG ratings and scores")}>
            {esgLoading ? (
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-3 text-xs text-terminal-muted">{t("Loading ESG data...")}</div>
            ) : esgError ? (
              <div className="rounded border border-rose-500/50 bg-rose-500/10 px-2 py-3 text-xs text-rose-300">{t("ESG data unavailable: {error}", { error: esgError })}</div>
            ) : (
            <div className="grid gap-2 lg:grid-cols-3">
              <MetricCell label="Environmental" value={fmtNum(esgLatest.environmentalScore ?? esgLatest.environmental_score ?? (stock as Record<string, unknown>).esg_environment)} />
              <MetricCell label="Social" value={fmtNum(esgLatest.socialScore ?? esgLatest.social_score ?? (stock as Record<string, unknown>).esg_social)} />
              <MetricCell label="Governance" value={fmtNum(esgLatest.governanceScore ?? esgLatest.governance_score ?? (stock as Record<string, unknown>).esg_governance)} />
              <MetricCell label="Total ESG" value={fmtNum(esgLatest.ESGScore ?? esgLatest.esgScore ?? esgLatest.esg_score)} />
              <MetricCell label="Risk Rating" value={String(esgLatest.rating || esgLatest.esgRiskRating || "N/A")} />
              <MetricCell label="Date" value={String(esgLatest.date || esgLatest.asOfDate || "N/A")} />
              <div className="lg:col-span-3">
                <DenseTable
                  id={`sec-hub-esg-${activeTicker}`}
                  rows={esgHistory}
                  columns={[
                    { key: "date", title: t("Date"), type: "text", frozen: true, width: 130, sortable: true, getValue: (r) => r.date || r.asOfDate },
                    { key: "environmental", title: t("Env"), type: "number", align: "right", sortable: true, getValue: (r) => r.environmentalScore || r.environmental_score },
                    { key: "social", title: t("Social"), type: "number", align: "right", sortable: true, getValue: (r) => r.socialScore || r.social_score },
                    { key: "governance", title: t("Gov"), type: "number", align: "right", sortable: true, getValue: (r) => r.governanceScore || r.governance_score },
                    { key: "esg", title: t("Total"), type: "number", align: "right", sortable: true, getValue: (r) => r.ESGScore || r.esgScore || r.esg_score },
                  ]}
                  rowKey={(row, idx) => `esg-${String(row.date || row.asOfDate || idx)}`}
                  height={260}
                />
              </div>
            </div>
            )}
          </TerminalPanel>
        ) : null}

        {tab === "tape" ? (
          <div className="min-h-[780px]">
            <TimeAndSales ticker={activeTicker} className="min-h-[780px]" />
          </div>
        ) : null}

        {/* Filings Intelligence + Tijori-style research pack, blended into existing tabs. */}
        {tab === "overview" ? (
          // Same column split as the Overview / Price row above, so the panel edges line up.
          <div className="grid gap-2 xl:grid-cols-[1.2fr_1fr]">
            <GrowthHeadwindsSummary symbol={activeTicker} market={selectedMarket} onOpenFilings={() => {
              const next = new URLSearchParams(searchParams);
              next.set("tab", "filings");
              setSearchParams(next, { replace: true });
            }} />
            <ReverseDcfCard symbol={activeTicker} market={selectedMarket} compact />
            <div className="xl:col-span-2">
              <CatalystConvictionPanel
                symbol={activeTicker}
                market={selectedMarket}
                onOpenScreener={() => navigate(`/equity/screener?symbol=${encodeURIComponent(activeTicker)}`)}
              />
            </div>
          </div>
        ) : null}
        {tab === "financials" ? (
          <BusinessMetricsSection symbol={activeTicker} market={selectedMarket} />
        ) : null}
        {tab === "underwrite" ? (
          <div className="grid min-w-0 grid-cols-1 gap-2">
            <UnderwritingTab symbol={activeTicker} market={selectedMarket} />
            <ReverseDcfCard symbol={activeTicker} market={selectedMarket} />
          </div>
        ) : null}
        {tab === "news" ? <ConcallSummaries symbol={activeTicker} market={selectedMarket} /> : null}
        {tab === "estimates" ? <GuidanceTracker symbol={activeTicker} market={selectedMarket} /> : null}
        {tab === "peers" ? <PeerKpiComparison symbol={activeTicker} market={selectedMarket} /> : null}
        {tab === "peers" ? <ValueChainSection symbol={activeTicker} market={selectedMarket} /> : null}
        {tab === "filings" ? <FilingsWorkspace symbol={activeTicker} market={selectedMarket} /> : null}
        {tab === "insider" ? <InsiderStockDetail ticker={activeTicker} /> : null}
      </div>
    </div>
  );
}
