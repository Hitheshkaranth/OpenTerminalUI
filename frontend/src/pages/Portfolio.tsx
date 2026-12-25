import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Area, AreaChart, Brush, CartesianGrid, Legend, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import {
  addHolding,
  addMutualFundHolding,
  deleteHolding,
  extractApiErrorMessage,
  fetchChart,
  fetchPortfolio,
  fetchPortfolioBenchmarkOverlay,
  fetchPortfolioCorrelation,
  fetchPortfolioDividends,
  fetchPortfolioRiskMetrics,
  fetchStockReturns,
  fetchTaxLots,
  searchMutualFunds,
  searchSymbols,
  type SearchSymbolItem,
} from "../api/client";
import { fetchAiRiskInsights, fetchCollectionBriefing } from "../api/client";
import { CountryFlag } from "../components/common/CountryFlag";
import { InstrumentBadges } from "../components/common/InstrumentBadges";
import { AllocationChart } from "../components/portfolio/AllocationChart";
import { BacktestResults } from "../components/portfolio/BacktestResults";
import { BenchmarkOverlayChart } from "../components/portfolio/BenchmarkOverlayChart";
import { CorrelationHeatmap } from "../components/portfolio/CorrelationHeatmap";
import { DividendTracker } from "../components/portfolio/DividendTracker";
import { PortfolioManager } from "../components/portfolio/PortfolioManager";
import { RiskMetricsPanel } from "../components/portfolio/RiskMetricsPanel";
import { TaxLotManager } from "../components/portfolio/TaxLotManager";
import { SymbolContextMenu } from "../components/common/SymbolContextMenu";
import { EarningsCalendar } from "../components/EarningsCalendar";
import { EarningsDateBadge } from "../components/EarningsDateBadge";
import { MutualFundPortfolioSection } from "../components/mutualFunds/MutualFundPortfolioSection";
import { PortfolioEventsCalendar } from "../components/PortfolioEventsCalendar";
import { TerminalBadge } from "../components/terminal/TerminalBadge";
import { TerminalButton } from "../components/terminal/TerminalButton";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { AiInsightCard } from "../components/terminal/AiInsightCard";
import { SavedViewsControl } from "../components/savedViews/SavedViewsControl";
import { ExportButton } from "../components/common/ExportButton";
import { TerminalInput } from "../components/terminal/TerminalInput";
import { usePortfolioEarnings } from "../hooks/useStocks";
import { useSettingsStore } from "../store/settingsStore";
import type {
  ChartPoint,
  MutualFund,
  PortfolioBenchmarkOverlay,
  PortfolioCorrelationResponse,
  PortfolioDividendTracker,
  PortfolioResponse,
  PortfolioRiskMetrics,
  TaxLotSummary,
} from "../types";
import { quickPicksForMarket } from "../utils/constants";
import { formatCompactMoney, formatMoney } from "../utils/formatters";
import { consumePendingSavedView } from "../workspace/savedViewRestore";
import { PortfolioImportDrawer } from "../components/portfolio/PortfolioImportDrawer";
import type { ImportResponse } from "../api/portfolioImport";
import { useT } from "../i18n";
import { formatDate as fmtDate, formatDateTime as fmtDateTime } from "../i18n/format";

const AttributionPanel = lazy(() => import("../components/portfolio/AttributionPanel"));

type MonthSlot = {
  key: string;
  label: string;
  endTs: number;
};

type PortfolioTrendPoint = {
  key: string;
  month: string;
  value: number;
  invested: number;
  pnl: number;
  pct: number | null;
  investments: Array<{ ticker: string; date: string }>;
};

type PortfolioHoldingRow = PortfolioResponse["items"][number];

const EMPTY_PORTFOLIO: PortfolioResponse = {
  items: [],
  summary: {
    total_cost: 0,
    total_value: 0,
    overall_pnl: 0,
  },
};

/**
 * A holding without a positive live quote is "price unavailable", not worth 0:
 * clear its value/P&L and recompute the totals so its cost never shows as a loss.
 */
type PortfolioSummaryExtras = { priced_cost?: number | null; unpriced_count?: number };
export type NormalizedPortfolioResponse = PortfolioResponse & { summary: PortfolioResponse["summary"] & PortfolioSummaryExtras };

export function normalizePortfolioResponse(res: PortfolioResponse): NormalizedPortfolioResponse {
  const items = res.items.map((row) =>
    Number(row.current_price) > 0 && row.current_value != null
      ? row
      : { ...row, current_price: null, current_value: null, pnl: null },
  );
  const sum = (rows: PortfolioResponse["items"]) => {
    let cost = 0;
    let value = 0;
    let pricedCost = 0;
    let priced = 0;
    for (const row of rows) {
      const rowCost = Number(row.quantity) * Number(row.avg_buy_price);
      cost += rowCost;
      if (row.current_value != null) {
        value += Number(row.current_value);
        pricedCost += rowCost;
        priced += 1;
      }
    }
    return {
      total_cost: cost,
      total_value: priced > 0 ? value : null,
      overall_pnl: priced > 0 ? value - pricedCost : null,
      priced_cost: pricedCost,
    };
  };
  const byCurrency: Record<string, PortfolioResponse["items"]> = {};
  for (const row of items) {
    if (row.currency) (byCurrency[row.currency] ??= []).push(row);
  }
  const totalsByCurrency = Object.fromEntries(
    Object.entries(byCurrency).map(([ccy, rows]) => {
      const { total_cost, total_value, overall_pnl } = sum(rows);
      return [ccy, { total_cost, total_value, overall_pnl }];
    }),
  );
  const unpricedCount = items.filter((row) => row.current_value == null).length;
  if (res.summary.mixed_currency) {
    return { items, summary: { ...res.summary, totals_by_currency: totalsByCurrency, priced_cost: null, unpriced_count: unpricedCount } };
  }
  const totals = sum(items);
  return {
    items,
    summary: {
      ...res.summary,
      total_cost: totals.total_cost,
      total_value: totals.total_value,
      overall_pnl: totals.overall_pnl,
      priced_cost: totals.priced_cost,
      unpriced_count: unpricedCount,
      totals_by_currency: Object.keys(totalsByCurrency).length ? totalsByCurrency : res.summary.totals_by_currency,
    },
  };
}

/**
 * Benchmark index and risk-free rate for the book: follow the holdings' currency when
 * it is a single INR/USD book, otherwise the selected market.
 */
export function portfolioBenchmarkFor(bookCurrency: string | null | undefined, market: string): { benchmark: string; riskFreeRate: number } {
  const ccy = String(bookCurrency || "").toUpperCase();
  const m = String(market || "").toUpperCase();
  const indian = ccy ? ccy === "INR" : m === "NSE" || m === "BSE" || m === "IN";
  return indian ? { benchmark: "NIFTY50", riskFreeRate: 0.06 } : { benchmark: "SP500", riskFreeRate: 0.04 };
}

function buildMonthSlots(items: PortfolioResponse["items"]): MonthSlot[] {
  const now = new Date();
  let start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  let hasBuyDate = false;

  for (const row of items) {
    const buy = new Date(`${row.buy_date}T00:00:00Z`);
    if (!Number.isFinite(buy.getTime())) continue;
    hasBuyDate = true;
    const buyMonthStart = new Date(Date.UTC(buy.getUTCFullYear(), buy.getUTCMonth(), 1));
    if (buyMonthStart.getTime() < start.getTime()) {
      start = buyMonthStart;
    }
  }

  if (!hasBuyDate) {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  }

  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const months: MonthSlot[] = [];
  for (let cursor = new Date(start); cursor.getTime() <= end.getTime(); cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const monthEnd = new Date(Date.UTC(year, month + 1, 1) - 1);
    months.push({
      key: `${year}-${String(month + 1).padStart(2, "0")}`,
      label: fmtDateTime(cursor, { month: "short", year: "2-digit", timeZone: "UTC" }, "en-US"),
      endTs: Math.floor(monthEnd.getTime() / 1000),
    });
  }
  return months;
}

function computePortfolioTrend(
  items: PortfolioResponse["items"],
  chartByTicker: Record<string, ChartPoint[]>,
): PortfolioTrendPoint[] {
  const slots = buildMonthSlots(items);
  const totals = new Array<number>(slots.length).fill(0);
  const invested = new Array<number>(slots.length).fill(0);
  const investmentEventsByMonth: Record<string, Array<{ ticker: string; date: string }>> = {};

  for (const row of items) {
    const points = (chartByTicker[row.ticker] ?? [])
      .filter((p) => Number.isFinite(Number(p.t)) && Number.isFinite(Number(p.c)))
      .sort((a, b) => Number(a.t) - Number(b.t));
    // No price history means no value to compare; don't count its cost as a loss.
    if (!points.length) continue;
    const qty = Number(row.quantity);
    const avg = Number(row.avg_buy_price);
    const buyTs = Math.floor(new Date(`${row.buy_date}T00:00:00Z`).getTime() / 1000);
    const buyDateSafe = new Date(`${row.buy_date}T00:00:00Z`);
    if (Number.isFinite(buyDateSafe.getTime())) {
      const eventKey = `${buyDateSafe.getUTCFullYear()}-${String(buyDateSafe.getUTCMonth() + 1).padStart(2, "0")}`;
      const dateLabel = fmtDate(buyDateSafe, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }, "en-US");
      investmentEventsByMonth[eventKey] = investmentEventsByMonth[eventKey] ?? [];
      investmentEventsByMonth[eventKey].push({ ticker: row.ticker, date: dateLabel });
    }
    const investedForHolding = qty * avg;
    if (!Number.isFinite(investedForHolding) || investedForHolding <= 0) continue;

    let idx = 0;
    let lastClose: number | null = null;
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      if (slot.endTs >= buyTs) {
        invested[i] += investedForHolding;
      }
      while (idx < points.length && Number(points[idx].t) <= slot.endTs) {
        lastClose = Number(points[idx].c);
        idx += 1;
      }
      if (slot.endTs >= buyTs && lastClose != null && Number.isFinite(lastClose)) {
        totals[i] += qty * lastClose;
      }
    }
  }

  return slots.map((slot, i) => {
    const pnl = totals[i] - invested[i];
    const pct = invested[i] > 0 ? (pnl / invested[i]) * 100 : null;
    return {
      key: slot.key,
      month: slot.label,
      value: totals[i],
      invested: invested[i],
      pnl,
      pct,
      investments: investmentEventsByMonth[slot.key] ?? [],
    };
  });
}

function formatPctValue(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "-";
  return `${value.toFixed(digits)}%`;
}

function daysSince(dateString: string): number | null {
  const ts = new Date(`${dateString}T00:00:00Z`).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffMs = Date.now() - ts;
  if (!Number.isFinite(diffMs)) return null;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function PortfolioPage() {
  const t = useT();
  // Context-specific keys whose English text differs from the key; falls back to `en` when untranslated.
  const tx = (key: string, en: string) => { const v = t(key); return v === key ? en : v; };
  const [searchParams, setSearchParams] = useSearchParams();
  const [portfolioView, setPortfolioView] = useState<"legacy" | "manager">(
    () => (searchParams.get("view") === "manager" ? "manager" : "legacy"),
  );
  const [portfolioMode, setPortfolioMode] = useState<"equity" | "mutual_funds">(
    () => (searchParams.get("mode") === "mutual_funds" ? "mutual_funds" : "equity"),
  );
  const [portfolioSection, setPortfolioSection] = useState<"overview" | "attribution">("overview");
  const [mfSchemeCode, setMfSchemeCode] = useState("");
  const [mfSchemeName, setMfSchemeName] = useState("");
  const [mfFundHouse, setMfFundHouse] = useState("");
  const [mfCategory, setMfCategory] = useState("");
  const [mfUnits, setMfUnits] = useState(10);
  const [mfAvgNav, setMfAvgNav] = useState(10);
  const [mfSuggestions, setMfSuggestions] = useState<MutualFund[]>([]);
  const [mfSuggestionsOpen, setMfSuggestionsOpen] = useState(false);
  const [mfRefreshToken, setMfRefreshToken] = useState(0);
  const [mfError, setMfError] = useState<string | null>(null);
  const [mfMessage, setMfMessage] = useState<string | null>(null);
  const [data, setData] = useState<PortfolioResponse>(EMPTY_PORTFOLIO);
  const [returnsMap, setReturnsMap] = useState<Record<string, { "1m"?: number | null; "1y"?: number | null }>>({});
  const [portfolioTrend, setPortfolioTrend] = useState<PortfolioTrendPoint[]>([]);
  const [portfolioTrendLoading, setPortfolioTrendLoading] = useState(false);
  const [trendRange, setTrendRange] = useState<"1Y" | "3Y" | "5Y" | "ALL">("ALL");
  const [swipeStartX, setSwipeStartX] = useState<number | null>(null);
  const [ticker, setTicker] = useState(() => quickPicksForMarket(useSettingsStore.getState().selectedMarket)[0]);
  const [quantity, setQuantity] = useState(10);
  const [avgBuyPrice, setAvgBuyPrice] = useState(2500);
  const [buyDate, setBuyDate] = useState("2025-01-01");
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [riskMetrics, setRiskMetrics] = useState<PortfolioRiskMetrics | null>(null);
  const [correlation, setCorrelation] = useState<PortfolioCorrelationResponse | null>(null);
  const [dividends, setDividends] = useState<PortfolioDividendTracker | null>(null);
  const [taxLots, setTaxLots] = useState<TaxLotSummary | null>(null);
  const [benchmarkOverlay, setBenchmarkOverlay] = useState<PortfolioBenchmarkOverlay | null>(null);
  const [tickerSuggestions, setTickerSuggestions] = useState<SearchSymbolItem[]>([]);
  const [isTickerSuggestionsOpen, setIsTickerSuggestionsOpen] = useState(false);
  const [holdingContextMenu, setHoldingContextMenu] = useState<{ row: PortfolioHoldingRow; x: number; y: number } | null>(null);
  const [showAddHolding, setShowAddHolding] = useState(false);
  const [showImportDrawer, setShowImportDrawer] = useState(false);

  useEffect(() => {
    const payload = consumePendingSavedView(window.location.pathname);
    if (!payload) return;
    const filters = payload.filters ?? {};
    if (filters.portfolioMode === "equity" || filters.portfolioMode === "mutual_funds") setPortfolioMode(filters.portfolioMode);
    if (filters.portfolioView === "legacy" || filters.portfolioView === "manager") setPortfolioView(filters.portfolioView);
    if (filters.portfolioSection === "overview" || filters.portfolioSection === "attribution") setPortfolioSection(filters.portfolioSection);
    if (filters.trendRange === "1Y" || filters.trendRange === "3Y" || filters.trendRange === "5Y" || filters.trendRange === "ALL") setTrendRange(filters.trendRange);
    if (typeof payload.selectedTicker === "string") setTicker(payload.selectedTicker);
  }, []);
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const quickPicks = quickPicksForMarket(selectedMarket);
  const tickerBoxRef = useRef<HTMLDivElement | null>(null);

  // Close the suggestion list on any click outside the ticker field (not only on Esc).
  useEffect(() => {
    if (!isTickerSuggestionsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (tickerBoxRef.current && !tickerBoxRef.current.contains(event.target as Node)) {
        setIsTickerSuggestionsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [isTickerSuggestionsOpen]);
  const searchRequestRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const portfolioSymbols = useMemo(
    () => Array.from(new Set((data?.items ?? []).map((x) => x.ticker).filter(Boolean))),
    [data?.items],
  );
  const attributionPortfolioId = searchParams.get("portfolioId")?.trim() || "current";
  const { data: portfolioEarnings = [] } = usePortfolioEarnings(portfolioSymbols, 60);
  const nextEarningsMap = useMemo(
    () =>
      portfolioEarnings.reduce<Record<string, (typeof portfolioEarnings)[number]>>((acc, row) => {
        const key = (row.symbol || "").toUpperCase();
        if (!key) return acc;
        if (!acc[key] || row.earnings_date < acc[key].earnings_date) acc[key] = row;
        return acc;
      }, {}),
    [portfolioEarnings],
  );

  useEffect(() => {
    const mode = searchParams.get("mode") === "mutual_funds" ? "mutual_funds" : "equity";
    setPortfolioMode(mode);
    setPortfolioView(searchParams.get("view") === "manager" ? "manager" : "legacy");
  }, [searchParams]);

  const switchPortfolioMode = useCallback((mode: "equity" | "mutual_funds") => {
    setPortfolioMode(mode);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (mode === "mutual_funds") next.set("mode", "mutual_funds");
      else next.delete("mode");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const switchPortfolioView = useCallback((view: "legacy" | "manager") => {
    // Manager and legacy are equity views; picking one leaves Mutual Funds mode.
    setPortfolioMode("equity");
    setPortfolioView(view);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("mode");
      if (view === "manager") next.set("view", "manager");
      else next.delete("view");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const tickerFieldFocused = () =>
    typeof document !== "undefined" && Boolean(tickerBoxRef.current?.contains(document.activeElement));

  const doTickerSearch = useCallback(async (q: string) => {
    if (q.length < 2) {
      setTickerSuggestions(quickPicksForMarket(selectedMarket).map((x) => ({ ticker: x, name: t("Quick pick") })));
      setIsTickerSuggestionsOpen(tickerFieldFocused());
      return;
    }
    const requestId = ++searchRequestRef.current;
    try {
      const merged = await searchSymbols(q, selectedMarket);
      const seen = new Set<string>();
      const res = merged.filter((item) => {
        const key = `${(item.ticker || "").toUpperCase()}::${(item.name || "").toUpperCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (requestId !== searchRequestRef.current) return;
      setTickerSuggestions(res);
      // Results that arrive after the field lost focus must not reopen the list over the page.
      setIsTickerSuggestionsOpen(res.length > 0 && tickerFieldFocused());
    } catch {
      if (requestId !== searchRequestRef.current) return;
      setTickerSuggestions([]);
      setIsTickerSuggestionsOpen(false);
    }
  }, [selectedMarket, t]);

  const pickTicker = useCallback((value: string) => {
    setTicker(value.trim().toUpperCase());
    setTickerSuggestions([]);
    setIsTickerSuggestionsOpen(false);
  }, []);

  const load = async () => {
    setLoading(true);
    setError(null);
    setPortfolioTrendLoading(true);
    try {
      const res = normalizePortfolioResponse(await fetchPortfolio());
      setData(res);
      const marketBenchmark = portfolioBenchmarkFor(res.summary.mixed_currency ? null : res.summary.currency, selectedMarket);
      const symbols = Array.from(new Set(res.items.map((x) => x.ticker).filter(Boolean)));
      const entries = await Promise.all(
        symbols.map(async (s) => {
          try {
            const val = await fetchStockReturns(s);
            return [s, { "1m": val["1m"] ?? null, "1y": val["1y"] ?? null }] as const;
          } catch {
            return [s, { "1m": null, "1y": null }] as const;
          }
        }),
      );
      setReturnsMap(Object.fromEntries(entries));

      const chartEntries = await Promise.all(
        symbols.map(async (s) => {
          try {
            const hist = await fetchChart(s, "1d", "max", selectedMarket);
            return [s, Array.isArray(hist?.data) ? hist.data : []] as const;
          } catch {
            return [s, []] as const;
          }
        }),
      );
      setPortfolioTrend(computePortfolioTrend(res.items, Object.fromEntries(chartEntries)));
      const [riskRes, corrRes, divRes, taxRes, benchRes] = await Promise.all([
        fetchPortfolioRiskMetrics({ benchmark: marketBenchmark.benchmark, risk_free_rate: marketBenchmark.riskFreeRate }).catch(() => null),
        fetchPortfolioCorrelation({ window: 60 }).catch(() => null),
        fetchPortfolioDividends({ days: 180 }).catch(() => null),
        fetchTaxLots().catch(() => null),
        fetchPortfolioBenchmarkOverlay({ benchmark: marketBenchmark.benchmark }).catch(() => null),
      ]);
      setRiskMetrics(riskRes);
      setCorrelation(corrRes);
      setDividends(divRes);
      setTaxLots(taxRes);
      setBenchmarkOverlay(benchRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to load portfolio"));
      setPortfolioTrend([]);
    } finally {
      setLoading(false);
      setPortfolioTrendLoading(false);
    }
  };

  const calcGrowth = (period: "1m" | "1y") => {
    if (!data) return { previous: 0, current: 0, growth: 0, pct: null as number | null };
    let previous = 0;
    let current = 0;
    for (const row of data.items) {
      if (row.current_value == null) continue;
      const r = returnsMap[row.ticker]?.[period];
      if (r == null || !Number.isFinite(Number(r)) || Number(r) <= -0.99) continue;
      const curr = Number(row.current_value);
      const prev = curr / (1 + Number(r));
      if (!Number.isFinite(prev)) continue;
      previous += prev;
      current += curr;
    }
    const growth = current - previous;
    const pct = previous > 0 ? (growth / previous) * 100 : null;
    return { previous, current, growth, pct };
  };

  const totalCost = data?.summary.total_cost ?? 0;
  const totalValue = data?.summary.total_value ?? 0;
  const extraSummary = (data?.summary ?? {}) as PortfolioSummaryExtras;
  const pricedCost = extraSummary.priced_cost ?? totalCost;
  const unpricedCount = extraSummary.unpriced_count ?? 0;
  // Only priced holdings carry P&L; an unpriced holding's cost is never counted as a loss.
  const overallPnl = data?.summary.overall_pnl ?? (totalValue - pricedCost);
  const lifetimePct = pricedCost > 0 ? (overallPnl / pricedCost) * 100 : 0;
  // Holdings are priced in their own currency; a mixed USD/INR book has no single total.
  const bookCurrency = data?.summary.currency ?? null;
  const mixedCurrency = Boolean(data?.summary.mixed_currency);
  const totalsByCurrency = data?.summary.totals_by_currency ?? {};
  const fmtBook = (value?: number | null) => formatMoney(value, bookCurrency);
  const fmtTotal = (value: number, key: "total_cost" | "total_value" | "overall_pnl") =>
    mixedCurrency
      ? Object.entries(totalsByCurrency).map(([ccy, tot]) => formatMoney(tot[key] ?? 0, ccy)).join(" + ") || "-"
      : fmtBook(value);
  const mom = calcGrowth("1m");
  const yoy = calcGrowth("1y");
  const holdingsCount = data?.items.length ?? 0;
  const winnersCount = (data?.items ?? []).filter((row) => (row.pnl ?? 0) > 0).length;
  const losersCount = (data?.items ?? []).filter((row) => (row.pnl ?? 0) < 0).length;
  const performanceToneClass = overallPnl >= 0 ? "text-terminal-pos" : "text-terminal-neg";
  const avgHoldingDays =
    holdingsCount > 0
      ? Math.round(
          (data?.items ?? [])
            .map((row) => daysSince(row.buy_date))
            .filter((d): d is number => d != null)
            .reduce((acc, d) => acc + d, 0) / Math.max(1, holdingsCount),
        )
      : 0;
  const bestHolding = (data?.items ?? [])
    .filter((row) => row.pnl != null)
    .sort((a, b) => Number(b.pnl ?? 0) - Number(a.pnl ?? 0))[0];
  const worstHolding = (data?.items ?? [])
    .filter((row) => row.pnl != null)
    .sort((a, b) => Number(a.pnl ?? 0) - Number(b.pnl ?? 0))[0];
  const topWeight = (data?.items ?? [])
    .map((row) => {
      const value = Number(row.current_value ?? 0);
      const weightPct = totalValue > 0 ? (value / totalValue) * 100 : 0;
      return { ticker: row.ticker, weightPct };
    })
    .sort((a, b) => b.weightPct - a.weightPct)[0];
  const sectorBuckets = (data?.items ?? []).reduce<Record<string, { value: number; invested: number; pnl: number }>>((acc, row) => {
    if (row.current_value == null) return acc;
    const key = (row.sector || "Unknown").trim() || "Unknown";
    const currentValue = Number(row.current_value);
    const invested = Number(row.quantity) * Number(row.avg_buy_price);
    const pnl = currentValue - invested;
    const prev = acc[key] ?? { value: 0, invested: 0, pnl: 0 };
    acc[key] = {
      value: prev.value + currentValue,
      invested: prev.invested + invested,
      pnl: prev.pnl + pnl,
    };
    return acc;
  }, {});
  const sectorData = Object.entries(sectorBuckets)
    .map(([sector, bucket]) => ({
      sector,
      value: bucket.value,
      pct: totalValue > 0 ? (bucket.value / totalValue) * 100 : 0,
      pnl: bucket.pnl,
      pnlPct: bucket.invested > 0 ? (bucket.pnl / bucket.invested) * 100 : null,
    }))
    .sort((a, b) => b.value - a.value);
  const trendSlice = (() => {
    if (trendRange === "ALL") return portfolioTrend;
    const monthsBack = trendRange === "1Y" ? 12 : trendRange === "3Y" ? 36 : 60;
    return portfolioTrend.slice(Math.max(0, portfolioTrend.length - monthsBack));
  })();
  const trendValues = trendSlice.flatMap((row) => [row.value, row.invested]).filter((v) => Number.isFinite(v));
  const trendMin = trendValues.length ? Math.min(...trendValues) : 0;
  const trendMax = trendValues.length ? Math.max(...trendValues) : 0;
  const trendSpread = Math.max(1, trendMax - trendMin);
  const yAxisDomain: [number, number] = [
    Math.max(0, trendMin - trendSpread * 0.12),
    trendMax + trendSpread * 0.12,
  ];
  const returnValues = trendSlice.map((row) => row.pct).filter((v): v is number => v != null && Number.isFinite(v));
  const returnMin = returnValues.length ? Math.min(...returnValues) : -5;
  const returnMax = returnValues.length ? Math.max(...returnValues) : 5;
  const returnSpread = Math.max(1, returnMax - returnMin);
  const returnDomain: [number, number] = [returnMin - returnSpread * 0.18, returnMax + returnSpread * 0.18];
  const closeHoldingContextMenu = () => setHoldingContextMenu(null);
  const handleImported = (_result: ImportResponse) => {
    // Refresh holdings behind the drawer; the drawer stays open so the user can
    // read the imported/skipped summary and close it with Done.
    void load();
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  useEffect(() => {
    if (portfolioMode !== "mutual_funds") return;
    const q = mfSchemeCode.trim();
    if (q.length < 2) {
      setMfSuggestions([]);
      setMfSuggestionsOpen(false);
      return;
    }
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const items = await searchMutualFunds(q);
        if (cancelled) return;
        setMfSuggestions(items.slice(0, 12));
        setMfSuggestionsOpen(items.length > 0);
      } catch {
        if (cancelled) return;
        setMfSuggestions([]);
        setMfSuggestionsOpen(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [mfSchemeCode, portfolioMode]);

  const pickMfSuggestion = (item: MutualFund) => {
    setMfSchemeCode(String(item.scheme_code));
    setMfSchemeName(item.scheme_name || "");
    setMfFundHouse(item.fund_house || "");
    setMfCategory(item.scheme_sub_category || item.scheme_category || "");
    if (Number.isFinite(Number(item.nav)) && Number(item.nav) > 0) {
      setMfAvgNav(Number(item.nav));
    }
    setMfSuggestionsOpen(false);
  };

  const renderPortfolioHero = (tableColumns: string) => (
    <section className="rounded-md border border-terminal-border/70 bg-terminal-panel/95 p-4 shadow-[0_10px_30px_rgba(0,0,0,0.18)] md:p-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <TerminalBadge variant="accent">{t("Portfolio")}</TerminalBadge>
            <TerminalBadge variant="neutral">{portfolioMode === "mutual_funds" ? t("Mutual Funds") : tx("Equity (asset class)", "Equity")}</TerminalBadge>
            {portfolioMode === "equity" && (searchParams.get("view") === "legacy" || portfolioView === "manager") && <TerminalBadge variant="info">{portfolioView === "manager" ? t("Portfolio Manager") : t("Legacy")}</TerminalBadge>}
          </div>
          <h1 className="max-w-4xl font-sans text-2xl font-semibold tracking-normal text-terminal-text md:text-3xl">
            {t("Your holdings, positioned and monitored.")}
          </h1>
          <p className="mt-2 max-w-3xl font-sans text-sm leading-6 text-terminal-muted">
            {t("Track allocation, risk, returns, and upcoming portfolio events from one focused workspace.")}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs md:min-w-[420px]">
          <div className="rounded-md border border-terminal-border bg-terminal-bg/70 p-3">
            <div className="font-sans text-[11px] text-terminal-muted">{t("Portfolio value")}</div>
            <div className="mt-1 text-xl font-semibold text-terminal-text">{fmtTotal(totalValue, "total_value")}</div>
          </div>
          <div className="rounded-md border border-terminal-border bg-terminal-bg/70 p-3">
            <div className="font-sans text-[11px] text-terminal-muted">{t("Return")}</div>
            <div className={`mt-1 text-xl font-semibold ${performanceToneClass}`}>{mixedCurrency ? "-" : formatPctValue(lifetimePct)}</div>
          </div>
          <div className="rounded-md border border-terminal-border bg-terminal-bg/70 p-3">
            <div className="font-sans text-[11px] text-terminal-muted">{t("Holdings")}</div>
            <div className="mt-1 text-xl font-semibold text-terminal-text">{holdingsCount.toLocaleString("en-IN")}</div>
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-3 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-end">
        <div className="flex flex-wrap items-center gap-2">
          <TerminalButton size="sm" variant={portfolioMode === "equity" ? "accent" : "default"} onClick={() => switchPortfolioMode("equity")}>
            {tx("Equity (asset class)", "Equity")}
          </TerminalButton>
          <TerminalButton size="sm" variant={portfolioMode === "mutual_funds" ? "accent" : "default"} onClick={() => switchPortfolioMode("mutual_funds")}>
            {t("Mutual Funds")}
          </TerminalButton>
          <TerminalButton size="sm" variant={portfolioMode === "equity" && portfolioView === "manager" ? "accent" : "default"} onClick={() => switchPortfolioView("manager")}>
            {t("Portfolio Manager")}
          </TerminalButton>
          {(searchParams.get("view") === "legacy" || portfolioView === "manager") && (
            <TerminalButton size="sm" variant={portfolioMode === "equity" && portfolioView === "legacy" ? "accent" : "default"} onClick={() => switchPortfolioView("legacy")}>
              {t("Legacy View")}
            </TerminalButton>
          )}
          <Link className="inline-flex min-h-8 items-center justify-center rounded-sm border border-terminal-border px-2 py-1 text-[10px] uppercase tracking-wide text-terminal-muted transition-colors hover:text-terminal-text" to="/equity/portfolio/lab">
            {t("Open Portfolio Lab")}
          </Link>
        </div>
        <SavedViewsControl
          pageLabel="Portfolio"
          capture={() => ({
            filters: { portfolioMode, portfolioView, portfolioSection, trendRange },
            activeTabs: { portfolioView, portfolioSection },
            selectedTicker: ticker,
            tableColumns,
          })}
        />
      </div>

      {portfolioMode === "equity" && portfolioView === "legacy" ? (
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          <TerminalButton size="sm" variant={portfolioSection === "overview" ? "accent" : "ghost"} onClick={() => setPortfolioSection("overview")}>
            {t("Overview")}
          </TerminalButton>
          <TerminalButton size="sm" variant={portfolioSection === "attribution" ? "accent" : "ghost"} onClick={() => setPortfolioSection("attribution")}>
            {t("Attribution")}
          </TerminalButton>
        </div>
      ) : null}
    </section>
  );

  if (portfolioMode === "mutual_funds") {
    return (
      <div className="min-h-full bg-[radial-gradient(circle_at_top_left,rgba(255,107,0,0.08),transparent_34rem)] p-3 md:p-5">
        <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-4">
          {renderPortfolioHero("mutual-funds-default")}
          <TerminalPanel title={t("Add Mutual Fund Holding")} subtitle={t("Portfolio: Mutual Funds")}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Scheme Code")}</label>
              <div className="relative">
                <TerminalInput
                  className="w-full text-xs"
                  value={mfSchemeCode}
                  onChange={(e) => setMfSchemeCode(e.target.value)}
                  onFocus={() => {
                    if (mfSuggestions.length > 0) setMfSuggestionsOpen(true);
                  }}
                  onBlur={() => {
                    setTimeout(() => setMfSuggestionsOpen(false), 120);
                  }}
                />
                {mfSuggestionsOpen && mfSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-8 z-10 max-h-64 overflow-auto rounded-sm border border-terminal-border bg-terminal-panel shadow-lg">
                    {mfSuggestions.map((item) => (
                      <button
                        key={item.scheme_code}
                        className="block w-full border-b border-terminal-border px-2 py-1 text-left hover:bg-terminal-bg"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickMfSuggestion(item);
                        }}
                      >
                        <div className="text-xs text-terminal-text">
                          {item.scheme_code} | {item.scheme_name}
                        </div>
                        <div className="text-[10px] text-terminal-muted">
                          {item.fund_house || t("Unknown Fund House")} | {item.scheme_sub_category || item.scheme_category || t("Other")}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Scheme Name")}</label>
              <TerminalInput className="w-full text-xs" value={mfSchemeName} onChange={(e) => setMfSchemeName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Fund House")}</label>
              <TerminalInput className="w-full text-xs" value={mfFundHouse} onChange={(e) => setMfFundHouse(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Category")}</label>
              <TerminalInput className="w-full text-xs" value={mfCategory} onChange={(e) => setMfCategory(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Units")}</label>
              <TerminalInput className="w-full text-xs" type="number" value={mfUnits} onChange={(e) => setMfUnits(Number(e.target.value))} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Avg NAV")}</label>
              <TerminalInput className="w-full text-xs" type="number" value={mfAvgNav} onChange={(e) => setMfAvgNav(Number(e.target.value))} />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Action")}</label>
              <TerminalButton
                variant="accent"
                className="w-full justify-center"
                onClick={async () => {
                  setMfError(null);
                  setMfMessage(null);
                  if (!mfSchemeCode.trim() || !/^\d+$/.test(mfSchemeCode.trim())) {
                    setMfError(t("Enter a valid numeric scheme code."));
                    return;
                  }
                  if (!Number.isFinite(mfUnits) || mfUnits <= 0 || !Number.isFinite(mfAvgNav) || mfAvgNav <= 0) {
                    setMfError(t("Units and Avg NAV must be greater than 0."));
                    return;
                  }
                  try {
                    let resolvedName = mfSchemeName.trim();
                    let resolvedHouse = mfFundHouse.trim();
                    let resolvedCategory = mfCategory.trim();
                    let resolvedAvgNav = mfAvgNav;
                    if (!resolvedName) {
                      const lookup = await searchMutualFunds(mfSchemeCode.trim());
                      const exact = lookup.find((x) => String(x.scheme_code) === mfSchemeCode.trim()) || lookup[0];
                      if (exact) {
                        resolvedName = exact.scheme_name || resolvedName;
                        resolvedHouse = exact.fund_house || resolvedHouse;
                        resolvedCategory = exact.scheme_sub_category || exact.scheme_category || resolvedCategory;
                        if (Number.isFinite(Number(exact.nav)) && Number(exact.nav) > 0) {
                          resolvedAvgNav = Number(exact.nav);
                          setMfAvgNav(resolvedAvgNav);
                        }
                        setMfSchemeName(resolvedName);
                        setMfFundHouse(resolvedHouse);
                        setMfCategory(resolvedCategory);
                      }
                    }
                    if (!resolvedName) {
                      setMfError(t("Could not resolve scheme details from scheme code. Pick a suggestion first."));
                      return;
                    }
                    await addMutualFundHolding({
                      scheme_code: Number(mfSchemeCode.trim()),
                      scheme_name: resolvedName,
                      fund_house: resolvedHouse || undefined,
                      category: resolvedCategory || undefined,
                      units: mfUnits,
                      avg_nav: resolvedAvgNav,
                    });
                    setMfMessage(t("Mutual fund holding added."));
                    setMfRefreshToken((n) => n + 1);
                  } catch (e) {
                    setMfError(e instanceof Error ? e.message : t("Failed to add mutual fund holding"));
                  }
                }}
              >
                {t("Add Holding")}
              </TerminalButton>
            </div>
            <div />
            <div />
            <div />
            <div />
          </div>
          {mfError && <div className="mt-2 text-xs text-terminal-neg">{mfError}</div>}
          {mfMessage && <div className="mt-2 text-xs text-terminal-pos">{mfMessage}</div>}
          </TerminalPanel>
          <MutualFundPortfolioSection refreshToken={mfRefreshToken} />
        </main>
      </div>
    );
  }

  if (portfolioView === "manager") {
    return (
      <div className="min-h-full bg-[radial-gradient(circle_at_top_left,rgba(255,107,0,0.08),transparent_34rem)] p-3 md:p-5">
        <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-4">
          {renderPortfolioHero("portfolio-manager-default")}
          <TerminalPanel title={t("Portfolio Manager")} subtitle={t("Manage holdings, allocations, and portfolio workflows")} bodyClassName="p-0">
            <PortfolioManager />
          </TerminalPanel>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[radial-gradient(circle_at_top_left,rgba(255,107,0,0.08),transparent_34rem)] p-3 md:p-5">
      <main className="mx-auto flex w-full max-w-[1680px] flex-col gap-4">
      {renderPortfolioHero("portfolio-overview-default")}
      {portfolioSection === "attribution" ? (
        <Suspense fallback={<div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs text-terminal-muted">{t("Loading attribution panel...")}</div>}>
          <AttributionPanel portfolioId={attributionPortfolioId} />
        </Suspense>
      ) : (
        <>
      <TerminalPanel title={t("Holdings")} subtitle={t("{count} positions", { count: holdingsCount })} actions={<div className="flex items-center gap-1.5"><ExportButton source="portfolio" data={data.items} /><TerminalButton size="sm" onClick={() => setShowAddHolding(true)}>{t("Add holding")}</TerminalButton><TerminalButton size="sm" onClick={() => setShowImportDrawer(true)}>{t("Import")}</TerminalButton></div>}>
        {holdingsCount === 0 ? (
          <div className="flex flex-col items-center gap-3 py-8">
            <div className="text-sm text-terminal-muted">{t("No holdings yet.")}</div>
            <div className="flex items-center gap-2">
              <TerminalButton size="sm" onClick={() => setShowImportDrawer(true)}>{t("Import CSV / Kite")}</TerminalButton>
              <TerminalButton size="sm" onClick={() => setShowAddHolding(true)}>{t("Add manually")}</TerminalButton>
            </div>
          </div>
        ) : (
          <>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded border border-terminal-accent/40 bg-terminal-bg px-2 py-1 text-terminal-text">
                    {t("Total Holdings:")} <span className="text-terminal-text">{holdingsCount}</span>
                  </span>
                  <span className="rounded border border-terminal-border/80 bg-terminal-bg px-2 py-1 text-terminal-text">
                    {t("Net Invested:")} <span className="text-terminal-text">{fmtTotal(totalCost, "total_cost")}</span>
                  </span>
                  <span className="rounded border border-terminal-border/80 bg-terminal-bg px-2 py-1 text-terminal-text">
                    {t("Net Current:")} <span className="text-terminal-text">{fmtTotal(totalValue, "total_value")}</span>
                  </span>
                  <span className={`rounded border px-2 py-1 ${overallPnl >= 0 ? "border-terminal-pos/60 bg-terminal-pos/10 text-terminal-pos" : "border-terminal-neg/60 bg-terminal-neg/10 text-terminal-neg"}`}>
                    {t("Net P&L:")} {fmtTotal(overallPnl, "overall_pnl")} ({mixedCurrency ? "-" : `${lifetimePct.toFixed(2)}%`})
                  </span>
                  {unpricedCount > 0 ? (
                    <span data-testid="portfolio-unpriced-note" className="rounded border border-terminal-border/80 bg-terminal-bg px-2 py-1 text-terminal-muted">
                      {t("{count} holding(s) have no live price and are left out of value and P&L.", { count: unpricedCount })}
                    </span>
                  ) : null}
                </div>
                <div className="overflow-auto">
                  <table className="min-w-full text-xs">
                <thead>
                  <tr className="border-b border-terminal-border text-terminal-muted">
                    <th className="px-2 py-1 text-left">{t("Flag")}</th>
                    <th className="px-2 py-1 text-left">{t("Ticker")}</th>
                    <th className="px-2 py-1 text-left">{t("Next Earnings")}</th>
                    <th className="px-2 py-1 text-left">{t("F&O")}</th>
                    <th className="px-2 py-1 text-right">{t("Qty")}</th>
                    <th className="px-2 py-1 text-right">{t("Avg Buy")}</th>
                    <th className="px-2 py-1 text-left">{t("Sector")}</th>
                    <th className="px-2 py-1 text-right">{t("Days Held")}</th>
                    <th className="px-2 py-1 text-right">{t("Current")}</th>
                    <th className="px-2 py-1 text-right">{t("Value")}</th>
                    <th className="px-2 py-1 text-right">{t("Weight")}</th>
                    <th className="px-2 py-1 text-right">{t("% Change")}</th>
                    <th className="px-2 py-1 text-right">{t("P&L Contrib")}</th>
                    <th className="px-2 py-1 text-right">{t("P&L")}</th>
                    <th className="px-2 py-1 text-right">{t("Action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => {
                    const invested = Number(row.quantity) * Number(row.avg_buy_price);
                    const current = row.current_value == null ? null : Number(row.current_value);
                    const pctChange = current != null && invested > 0 ? ((current - invested) / invested) * 100 : null;
                    const weightPct = totalValue > 0 && current != null ? (current / totalValue) * 100 : null;
                    const pnlContribPct = overallPnl !== 0 && row.pnl != null ? (Number(row.pnl) / overallPnl) * 100 : null;
                    const heldDays = daysSince(row.buy_date);
                    const pnlClass =
                      row.pnl == null ? "text-terminal-muted" : row.pnl >= 0 ? "text-terminal-pos" : "text-terminal-neg";
                    const pctClass =
                      pctChange == null ? "text-terminal-muted" : pctChange >= 0 ? "text-terminal-pos" : "text-terminal-neg";
                    const contribClass =
                      pnlContribPct == null ? "text-terminal-muted" : pnlContribPct >= 0 ? "text-terminal-pos" : "text-terminal-neg";
                    return (
                      <tr
                        key={row.id}
                        className="border-b border-terminal-border/50"
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setHoldingContextMenu({ row, x: event.clientX, y: event.clientY });
                        }}
                      >
                        <td className="px-2 py-1">
                          <CountryFlag countryCode={row.country_code} flagEmoji={row.flag_emoji} />
                        </td>
                        <td className="px-2 py-1">{row.ticker}</td>
                        <td className="px-2 py-1">
                          <EarningsDateBadge event={nextEarningsMap[row.ticker.toUpperCase()]} />
                        </td>
                        <td className="px-2 py-1">
                          <InstrumentBadges exchange={row.exchange} hasFutures={row.has_futures} hasOptions={row.has_options} />
                        </td>
                        <td className="px-2 py-1 text-right">{row.quantity}</td>
                        <td className="px-2 py-1 text-right">{formatMoney(row.avg_buy_price, row.currency)}</td>
                        <td className="px-2 py-1">{row.sector || "-"}</td>
                        <td className="px-2 py-1 text-right">{heldDays == null ? "-" : heldDays}</td>
                        <td className="px-2 py-1 text-right">{formatMoney(row.current_price ?? undefined, row.currency)}</td>
                        <td className="px-2 py-1 text-right">{formatMoney(row.current_value ?? undefined, row.currency)}</td>
                        <td className="px-2 py-1 text-right text-terminal-text">{formatPctValue(weightPct, 2)}</td>
                        <td className={`px-2 py-1 text-right ${pctClass}`}>{formatPctValue(pctChange, 2)}</td>
                        <td className={`px-2 py-1 text-right ${contribClass}`}>{formatPctValue(pnlContribPct, 2)}</td>
                        <td className={`px-2 py-1 text-right ${pnlClass}`}>{formatMoney(row.pnl ?? undefined, row.currency)}</td>
                        <td className="px-2 py-1 text-right">
                          <button
                            className="rounded border border-terminal-border px-2 py-1"
                            onClick={async () => {
                              try {
                                await deleteHolding(row.id);
                                await load();
                              } catch (e) {
                                setError(e instanceof Error ? e.message : t("Failed to delete holding"));
                              }
                            }}
                          >
                            {t("Delete")}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                  </table>
                </div>
          </>
        )}
      </TerminalPanel>

      {showAddHolding && (
        <TerminalPanel
          title={t("Add Holding")}
          subtitle={t("Market: {market}", { market: selectedMarket })}
          actions={<TerminalButton size="sm" onClick={() => setShowAddHolding(false)}>{t("Hide")}</TerminalButton>}
        >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Ticker")}</label>
            <div className="relative" ref={tickerBoxRef}>
              <TerminalInput
                className="w-full text-xs"
                value={ticker}
                placeholder={t("Search {market} ticker", { market: selectedMarket })}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setTicker(next);
                  if (debounceRef.current) clearTimeout(debounceRef.current);
                  debounceRef.current = setTimeout(() => {
                    void doTickerSearch(next);
                  }, 250);
                }}
                onFocus={() => {
                  if (tickerSuggestions.length > 0 && ticker.length >= 2) {
                    setIsTickerSuggestionsOpen(true);
                  }
                }}
                onBlur={() => {
                  setTimeout(() => setIsTickerSuggestionsOpen(false), 120);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setTickerSuggestions([]);
                    setIsTickerSuggestionsOpen(false);
                  }
                }}
              />
              {isTickerSuggestionsOpen && tickerSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-8 z-10 max-h-64 overflow-auto rounded-sm border border-terminal-border bg-terminal-panel shadow-lg">
                  {tickerSuggestions.map((item) => (
                    <button
                      key={`${item.ticker}:${item.name}`}
                      className="block w-full border-b border-terminal-border px-2 py-1 text-left text-xs text-terminal-text hover:bg-terminal-bg"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickTicker(item.ticker);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <CountryFlag countryCode={item.country_code} flagEmoji={item.flag_emoji} size="sm" />
                        <span>{item.ticker}</span>
                        <span className="text-terminal-muted">- {item.name}</span>
                        {item.exchange ? <span className="text-terminal-muted">({item.exchange})</span> : null}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Qty")}</label>
            <TerminalInput
              className={`w-full text-xs ${fieldErrors.quantity ? "border-terminal-neg" : ""}`}
              type="number"
              value={quantity}
              onChange={(e) => {
                setQuantity(Number(e.target.value));
                setFieldErrors(prev => ({ ...prev, quantity: "" }));
              }}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Avg Buy")}</label>
            <TerminalInput
              className={`w-full text-xs ${fieldErrors.avgBuyPrice ? "border-terminal-neg" : ""}`}
              type="number"
              value={avgBuyPrice}
              onChange={(e) => {
                setAvgBuyPrice(Number(e.target.value));
                setFieldErrors(prev => ({ ...prev, avgBuyPrice: "" }));
              }}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wide text-terminal-muted">{t("Buy Date")}</label>
            <TerminalInput
              className={`w-full text-xs ${fieldErrors.buyDate ? "border-terminal-neg" : ""}`}
              type="date"
              value={buyDate}
              onChange={(e) => {
                setBuyDate(e.target.value);
                setFieldErrors(prev => ({ ...prev, buyDate: "" }));
              }}
            />
          </div>
          <div className="flex items-end">
            <TerminalButton
              variant="accent"
              className="w-full justify-center"
              disabled={submitting}
              onClick={async () => {
                const errors: Record<string, string> = {};
                if (!ticker || !ticker.trim()) errors.ticker = t("Ticker is required");
                if (quantity <= 0) errors.quantity = t("Qty > 0 required");
                if (avgBuyPrice <= 0) errors.avgBuyPrice = t("Price > 0 required");
                if (!buyDate) errors.buyDate = t("Date required");

                if (Object.keys(errors).length > 0) {
                  setFieldErrors(errors);
                  return;
                }

                setFieldErrors({});
                setSubmitting(true);
                setError(null);
                try {
                  await addHolding({ ticker: ticker.trim().toUpperCase(), quantity, avg_buy_price: avgBuyPrice, buy_date: buyDate });
                  await load();
                  // Reset form on success
                  setTicker("");
                  setQuantity(1);
                  setAvgBuyPrice(0);
                } catch (e: any) {
                  const status = e.response?.status;
                  if (status === 401 || status === 403) {
                    setError(t("Session expired. Please sign in again."));
                  } else {
                    setError(extractApiErrorMessage(e, t("Failed to add holding")));
                  }
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              {submitting ? t("Adding...") : t("Add Holding")}
            </TerminalButton>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wide text-terminal-muted">{t("Quick Picks:")}</span>
          {quickPicks.map((symbol) => (
            <TerminalButton
              key={symbol}
              className={`px-1.5 py-0.5 text-[10px] normal-case tracking-normal ${
                ticker === symbol
                  ? "border-terminal-accent bg-terminal-accent/20 text-terminal-accent"
                  : "border-terminal-border text-terminal-muted hover:text-terminal-text"
              }`}
              onClick={() => pickTicker(symbol)}
            >
              {symbol}
            </TerminalButton>
          ))}
        </div>
      </TerminalPanel>
            )}

      {loading && <div className="text-xs text-terminal-muted">{t("Loading portfolio...")}</div>}
      {error && <div className="rounded border border-terminal-neg bg-terminal-neg/10 p-3 text-xs text-terminal-neg">{error}</div>}
      {(
        <>
          <TerminalPanel title={t("Portfolio Summary")} subtitle={t("Value, returns, win rate, and holding age")}>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
              <div className="rounded border border-terminal-accent/50 bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{t("Portfolio Value")}</div>
                <div className="mt-1 text-sm font-semibold leading-none text-terminal-text md:text-base [font-variant-numeric:tabular-nums]">
                  {fmtTotal(totalValue, "total_value")}
                </div>
              </div>
              <div className="rounded border border-terminal-border/80 bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{t("Invested")}</div>
                <div className="mt-1 text-sm font-semibold leading-none text-terminal-text md:text-base [font-variant-numeric:tabular-nums]">
                  {fmtTotal(totalCost, "total_cost")}
                </div>
              </div>
              <div className={`rounded border bg-terminal-bg px-3 py-2 ${overallPnl >= 0 ? "border-terminal-pos/60" : "border-terminal-neg/60"}`}>
                <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{t("Unrealized P&L")}</div>
                <div className={`mt-1 text-sm font-semibold leading-none md:text-base [font-variant-numeric:tabular-nums] ${performanceToneClass}`}>
                  {fmtTotal(overallPnl, "overall_pnl")}
                </div>
              </div>
              <div className={`rounded border bg-terminal-bg px-3 py-2 ${lifetimePct >= 0 ? "border-terminal-pos/60" : "border-terminal-neg/60"}`}>
                <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{t("Total Return")}</div>
                <div className={`mt-1 text-sm font-semibold leading-none md:text-base [font-variant-numeric:tabular-nums] ${performanceToneClass}`}>
                  {formatPctValue(lifetimePct)}
                </div>
              </div>
              <div className="rounded border border-terminal-border/80 bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{t("Win Rate")}</div>
                <div className="mt-1 text-sm font-semibold leading-none text-terminal-text md:text-base [font-variant-numeric:tabular-nums]">
                  {holdingsCount > 0 ? formatPctValue((winnersCount / holdingsCount) * 100) : "-"}
                </div>
              </div>
              <div className="rounded border border-terminal-border/80 bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{t("Avg Days Held")}</div>
                <div className="mt-1 text-sm font-semibold leading-none text-terminal-text md:text-base [font-variant-numeric:tabular-nums]">
                  {avgHoldingDays || 0}
                </div>
              </div>
            </div>
          </TerminalPanel>

          <TerminalPanel title={t("Portfolio Leaders")} subtitle={t("Best, worst, concentration, and winners split")}>
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-4">
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-terminal-muted">
                {t("Best Contributor:")}{" "}
                <span className="text-terminal-pos">
                  {bestHolding ? `${bestHolding.ticker} (${formatMoney(bestHolding.pnl ?? 0, bestHolding.currency)})` : "-"}
                </span>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-terminal-muted">
                {t("Worst Contributor:")}{" "}
                <span className="text-terminal-neg">
                  {worstHolding ? `${worstHolding.ticker} (${formatMoney(worstHolding.pnl ?? 0, worstHolding.currency)})` : "-"}
                </span>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-terminal-muted">
                {t("Top Concentration:")}{" "}
                <span className="text-terminal-text">
                  {topWeight ? `${topWeight.ticker} (${formatPctValue(topWeight.weightPct, 1)})` : "-"}
                </span>
              </div>
              <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-terminal-muted">
                {t("Holdings Split:")}{" "}
                <span className="text-terminal-pos">{t("{count} winners", { count: winnersCount })}</span> /{" "}
                <span className="text-terminal-neg">{t("{count} losers", { count: losersCount })}</span>
              </div>
            </div>
          </TerminalPanel>

          <div className="grid gap-3 xl:grid-cols-2">
            <div className="space-y-3">
              <RiskMetricsPanel metrics={riskMetrics} />
              <AiInsightCard
                title={t("AI Risk Assessment")}
                description={t("Narrative interpretation of portfolio risk, concentration, and tail-risk posture")}
                fetcher={() => fetchAiRiskInsights(riskMetrics || {}, "portfolio")}
              />
            </div>
            <CorrelationHeatmap data={correlation} />
            <DividendTracker data={dividends} />
            <BenchmarkOverlayChart data={benchmarkOverlay} />
            <div className="xl:col-span-2">
              <TaxLotManager
                data={taxLots}
                onRefresh={async () => {
                  const refreshed = await fetchTaxLots();
                  setTaxLots(refreshed);
                }}
              />
            </div>
            <TerminalPanel title={t("Upcoming Earnings")} subtitle={t("Next scheduled reports")}>
              <div className="space-y-2">
                {portfolioEarnings.slice(0, 5).map((row) => (
                  <div key={`${row.symbol}-${row.earnings_date}`} className="flex items-center justify-between rounded border border-terminal-border bg-terminal-bg px-2 py-1">
                    <span className="text-xs text-terminal-text">{row.symbol}</span>
                    <EarningsDateBadge event={row} />
                  </div>
                ))}
                {portfolioEarnings.length === 0 ? <div className="text-xs text-terminal-muted">{t("No upcoming earnings.")}</div> : null}
              </div>
            </TerminalPanel>
            <EarningsCalendar symbols={portfolioSymbols} />
          </div>

          <PortfolioEventsCalendar symbols={portfolioSymbols} days={30} />

          <div className="grid gap-3 xl:grid-cols-12">
            <TerminalPanel
              className="xl:col-span-12"
              title={t("Portfolio Movement & Historical Return")}
              subtitle={t("Monthly value, invested baseline, and return percentage")}
              actions={
                <div className="flex items-center gap-1 text-[11px]">
                  {(["1Y", "3Y", "5Y", "ALL"] as const).map((r) => (
                    <button
                      key={r}
                      className={`rounded border px-1.5 py-0.5 ${
                        trendRange === r
                          ? "border-terminal-accent text-terminal-accent"
                          : "border-terminal-border text-terminal-muted hover:text-terminal-text"
                      }`}
                      onClick={() => setTrendRange(r)}
                    >
                      {r === "ALL" ? t("ALL") : r}
                    </button>
                  ))}
                </div>
              }
            >
              <div
                className="h-[26rem] w-full"
                onTouchStart={(e) => setSwipeStartX(e.touches[0]?.clientX ?? null)}
                onTouchEnd={(e) => {
                  if (swipeStartX == null) return;
                  const delta = (e.changedTouches[0]?.clientX ?? 0) - swipeStartX;
                  setSwipeStartX(null);
                  const order: Array<"1Y" | "3Y" | "5Y" | "ALL"> = ["1Y", "3Y", "5Y", "ALL"];
                  const idx = order.indexOf(trendRange);
                  if (delta < -60 && idx < order.length - 1) setTrendRange(order[idx + 1]);
                  if (delta > 60 && idx > 0) setTrendRange(order[idx - 1]);
                }}
              >
                {portfolioTrendLoading ? (
                  <div className="text-xs text-terminal-muted">{t("Loading monthly portfolio movement...")}</div>
                ) : trendSlice.length === 0 ? (
                  <div className="text-xs text-terminal-muted">{t("No monthly portfolio movement data available.")}</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendSlice}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#2a2f3a" />
                      <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#8e98a8", fontSize: 10 }} />
                      <YAxis
                        yAxisId="value"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#8e98a8", fontSize: 10 }}
                        width={88}
                        tickCount={6}
                        domain={yAxisDomain}
                        tickFormatter={(value: number) => formatCompactMoney(value, bookCurrency)}
                      />
                      <YAxis
                        yAxisId="return"
                        orientation="right"
                        axisLine={false}
                        tickLine={false}
                        width={64}
                        tick={{ fill: "#8e98a8", fontSize: 10 }}
                        domain={returnDomain}
                        tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                      />
                      <Tooltip
                        contentStyle={{ border: "1px solid #2a2f3a", background: "#0c0f14", color: "#d8dde7" }}
                        formatter={(value: number | string | undefined, name: string | undefined) =>
                          name === t("Portfolio Value") || name === t("Invested Baseline")
                            ? [fmtBook(Number(value ?? 0)), name]
                            : name === t("Return %")
                            ? [`${Number(value ?? 0).toFixed(2)}%`, t("Return %")]
                            : [String(value ?? "-"), name ?? "Value"]
                        }
                        content={({ active, payload, label }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const row = payload[0]?.payload as PortfolioTrendPoint | undefined;
                          return (
                            <div className="rounded border border-terminal-border bg-terminal-panel px-3 py-2 text-xs text-terminal-text">
                              <div className="mb-1 font-semibold">{t("Month: {month}", { month: String(label ?? "") })}</div>
                              <div>{t("Portfolio Value: {value}", { value: fmtBook(row?.value ?? 0) })}</div>
                              <div>{t("Invested Baseline: {value}", { value: fmtBook(row?.invested ?? 0) })}</div>
                              <div className={row && row.pnl >= 0 ? "text-terminal-pos" : "text-terminal-neg"}>
                                {t("Return: {value}", { value: fmtBook(row?.pnl ?? 0) })} ({row?.pct == null ? "-" : `${row.pct.toFixed(2)}%`})
                              </div>
                              {row && row.investments.length > 0 && (
                                <div className="mt-1 border-t border-terminal-border pt-1 text-terminal-accent">
                                  {t("Invested: {items}", { items: row.investments.map((x) => `${x.ticker} (${x.date})`).join(", ") })}
                                </div>
                              )}
                            </div>
                          );
                        }}
                        labelFormatter={(label) => t("Month: {month}", { month: String(label ?? "") })}
                      />
                      <Legend wrapperStyle={{ color: "#d8dde7", fontSize: "11px" }} />
                      <Area
                        yAxisId="value"
                        type="monotone"
                        dataKey="value"
                        name={t("Portfolio Value")}
                        fill="#00c176"
                        fillOpacity={0.22}
                        stroke="#00c176"
                        strokeWidth={2.2}
                        dot={{ r: 1.5 }}
                        activeDot={{ r: 4 }}
                      />
                      <Area
                        yAxisId="value"
                        type="monotone"
                        dataKey="invested"
                        name={t("Invested Baseline")}
                        fill="#5aa9ff"
                        fillOpacity={0.09}
                        stroke="#5aa9ff"
                        strokeWidth={1.8}
                        dot={false}
                        activeDot={{ r: 3 }}
                      />
                      <Line
                        yAxisId="return"
                        type="monotone"
                        dataKey="pct"
                        name={t("Return %")}
                        stroke="#fbbf24"
                        strokeWidth={1.8}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                      {trendSlice
                        .filter((row) => row.investments.length > 0)
                        .map((row) => (
                          <ReferenceDot
                            key={`inv-${row.key}`}
                            yAxisId="value"
                            x={row.month}
                            y={row.value}
                            r={3}
                            fill="#fbbf24"
                            stroke="#fbbf24"
                            label={{
                              value:
                                row.investments.length === 1
                                  ? `${row.investments[0].ticker} ${row.investments[0].date}`
                                  : `${row.investments[0].ticker} +${row.investments.length - 1}`,
                              position: "top",
                              fill: "#fbbf24",
                              fontSize: 10,
                            }}
                          />
                        ))}
                      {trendSlice.length > 18 && (
                        <Brush
                          dataKey="month"
                          height={18}
                          stroke="#8e98a8"
                          travellerWidth={8}
                          startIndex={Math.max(0, trendSlice.length - 24)}
                          endIndex={trendSlice.length - 1}
                        />
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="mt-2 text-[11px] text-terminal-muted">
                {t("Historical monthly returns are now derived from full available price history and shown as Return % (right axis).")}
              </div>
            </TerminalPanel>

            <div className="grid gap-3 xl:col-span-12 xl:grid-cols-2">
              <TerminalPanel title={t("Portfolio Signals")} subtitle={t("Momentum and concentration markers")}>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2">
                    <div className="text-terminal-muted">{t("MoM")}</div>
                    <div className={mom.growth >= 0 ? "text-terminal-pos" : "text-terminal-neg"}>
                      {fmtBook(mom.growth)} ({formatPctValue(mom.pct)})
                    </div>
                  </div>
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2">
                    <div className="text-terminal-muted">{t("YoY")}</div>
                    <div className={yoy.growth >= 0 ? "text-terminal-pos" : "text-terminal-neg"}>
                      {fmtBook(yoy.growth)} ({formatPctValue(yoy.pct)})
                    </div>
                  </div>
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2">
                    <div className="text-terminal-muted">{t("Best")}</div>
                    <div className="text-terminal-pos">{bestHolding ? bestHolding.ticker : "-"}</div>
                  </div>
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2">
                    <div className="text-terminal-muted">{t("Worst")}</div>
                    <div className="text-terminal-neg">{worstHolding ? worstHolding.ticker : "-"}</div>
                  </div>
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2">
                    <div className="text-terminal-muted">{t("Top Weight")}</div>
                    <div className="text-terminal-text">{topWeight ? `${topWeight.ticker} ${formatPctValue(topWeight.weightPct, 1)}` : "-"}</div>
                  </div>
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2">
                    <div className="text-terminal-muted">{t("Sectors")}</div>
                    <div className="text-terminal-text">{Object.keys(sectorBuckets).length}</div>
                  </div>
                </div>
              </TerminalPanel>

              <TerminalPanel title={t("Sector Allocation")} subtitle={t("Current value distribution")}>
                <AllocationChart data={sectorData} />
              </TerminalPanel>
            </div>
          </div>
        </>
      )}

      {holdingContextMenu ? (
        <SymbolContextMenu
          open={Boolean(holdingContextMenu)}
          symbol={holdingContextMenu.row.ticker}
          anchor={{ x: holdingContextMenu.x, y: holdingContextMenu.y }}
          onClose={closeHoldingContextMenu}
          customActions={[
            {
              id: "portfolio-delete-holding",
              label: t("Delete Holding"),
              danger: true,
              onAction: async () => {
                await deleteHolding(holdingContextMenu.row.id);
                closeHoldingContextMenu();
                await load();
              },
            },
          ]}
        />
      ) : null}

      <BacktestResults initialTickers={(data?.items ?? []).map((row) => row.ticker)} />
      <PortfolioImportDrawer open={showImportDrawer} onClose={() => setShowImportDrawer(false)} onImported={handleImported} />
        </>
      )}
      </main>
    </div>
  );
}
