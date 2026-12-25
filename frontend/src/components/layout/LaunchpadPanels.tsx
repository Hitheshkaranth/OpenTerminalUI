import { useEffect, useMemo, useState, useRef, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { AgentAvatar, AiThinking, AiWorkingBeam } from "../ai/AiVisuals";
import {
  fetchAlerts,
  fetchMarketStatus,
  fetchNewsByTicker,
  fetchPortfolio,
  fetchSectorAllocation,
  fetchTopBarTickers,
  fetchWatchlist,
  fetchYieldCurve,
  aiQuery,
  fetchWatchlists,
} from "../../api/client";
import { fetchExpiries, fetchOptionChain } from "../../fno/api/fnoApi";
import { useStock, useStockHistory } from "../../hooks/useStocks";
import { useSettingsStore } from "../../store/settingsStore";
import { useQuotesStore, useQuotesStream } from "../../realtime/useQuotesStream";
import type { AlertRule, WatchlistItem } from "../../types";
import type { LaunchpadPanelConfig } from "./LaunchpadContext";
import { TradingChart } from "../chart/TradingChart";
import { OrderBookPanel } from "../market/OrderBookPanel";
import { HeatmapView } from "../watchlist/HeatmapView";
import { SectorRotationMap } from "../analysis/SectorRotationMap";
import { OptionChainTable } from "../../fno/components/OptionChainTable";
import { PanelBody } from "./PanelChrome";
import { AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip } from "recharts";
import { Send, Sparkles, User } from "lucide-react";
import { HotKeyPanel } from "../trading/HotKeyPanel";

import { withinDateRange, type WorkspaceGroupContext } from "../../workspace/groupContext";
import { useT } from "../../i18n";

type PanelProps = { panel: LaunchpadPanelConfig };

export function LaunchpadTemplatePlaceholderPanel({ panel }: PanelProps) {
  const t = useT();
  return (
    <PanelBody className="flex h-full min-h-[160px] flex-col justify-between gap-3">
      <div>
        <div className="ot-type-panel-title text-terminal-accent">{t(panel.title)}</div>
        <div className="mt-1 text-xs text-terminal-muted">
          {t("{type} is available as a saved Launchpad template slot but does not have a dedicated embedded panel yet.", { type: panel.type })}
        </div>
      </div>
      <div className="rounded-sm border border-terminal-border bg-terminal-bg px-2 py-1 text-[10px] text-terminal-muted">
        {panel.symbol ? t("Symbol: {symbol}", { symbol: panel.symbol }) : t("Assign a symbol or replace this panel from the Launchpad toolbar.")}
      </div>
    </PanelBody>
  );
}

export function LaunchpadAIResearchPanel({ panel }: PanelProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant', text: string }>>([
    { role: 'assistant', text: "Hello! I'm your AI Research Copilot. Ask me about market data, comparisons, or to find specific stocks." }
  ]);
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading]);

  const handleSend = async () => {
    if (!query.trim() || loading) return;
    const currentQuery = query;
    setQuery("");
    setMessages(prev => [...prev, { role: 'user', text: currentQuery }]);
    setLoading(true);

    try {
      const result = await aiQuery(currentQuery, {
        active_symbol: panel.symbol,
        history: messages.slice(-5).map(m => m.text)
      });
      setMessages(prev => [...prev, { role: 'assistant', text: result.explanation }]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', text: t("Error: Failed to connect to AI service.") }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-terminal-bg">
      <div ref={scrollRef} className="flex-grow overflow-auto p-3 space-y-4">
        {messages.map((m, i) => (
          <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : ''}`}>
            {m.role === 'assistant' && <AgentAvatar still size={24} className="shrink-0" />}
            <div className={`max-w-[85%] rounded-sm px-3 py-2 text-xs leading-relaxed ${
              m.role === 'user'
                ? 'bg-terminal-accent text-terminal-bg font-bold'
                : 'bg-terminal-panel border border-terminal-border text-terminal-text'
            }`}>
              {m.role === 'assistant' ? t(m.text) : m.text}
            </div>
            {m.role === 'user' && (
              <div className="h-6 w-6 shrink-0 rounded-full bg-terminal-muted/20 flex items-center justify-center text-terminal-muted">
                <User size={14} />
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex gap-3">
            <AgentAvatar busy size={24} className="shrink-0" />
            <div className="rounded-sm border border-terminal-border bg-terminal-panel px-3 py-1.5">
              <AiThinking activity="thinking" label={t("Thinking…")} />
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-terminal-border p-2">
        <AiWorkingBeam active={loading}>
        <div className="flex items-center gap-2 rounded-sm border border-terminal-border bg-terminal-panel px-2">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSend()}
            placeholder={t("Ask research question...")}
            className="h-9 min-w-0 flex-grow bg-transparent text-xs outline-none"
          />
          <button
            onClick={handleSend}
            disabled={!query.trim() || loading}
            className="text-terminal-accent disabled:text-terminal-muted hover:text-terminal-text transition-colors"
          >
            <Send size={16} />
          </button>
        </div>
        </AiWorkingBeam>
      </div>
    </div>
  );
}

export function LaunchpadOptionChainPanel({ panel }: PanelProps) {
  const t = useT();
  const [expiry, setExpiry] = useState<string>("");
  const symbol = panel.symbol || "AAPL";

  const { data: expiries } = useQuery({
    queryKey: ["fno-expiries", symbol],
    queryFn: () => fetchExpiries(symbol),
  });

  useEffect(() => {
    if (expiries?.length && !expiry) {
      setExpiry(expiries[0]);
    }
  }, [expiries, expiry]);

  const { data: chain, isLoading } = useQuery({
    queryKey: ["fno-chain", symbol, expiry, 10],
    queryFn: () => fetchOptionChain(symbol, expiry || undefined, 10),
    enabled: !!expiry,
  });

  if (isLoading) return <div className="p-4 text-[10px] text-terminal-muted animate-pulse">{t("LOADING CHAIN...")}</div>;

  return (
    <div className="flex h-full flex-col p-1 overflow-hidden">
      <div className="flex items-center gap-2 mb-1">
        <div className="text-[10px] font-bold text-terminal-accent">{symbol}</div>
        <select
          className="bg-terminal-bg text-[9px] border border-terminal-border rounded px-1 outline-none"
          value={expiry}
          onChange={(e) => setExpiry(e.target.value)}
        >
          {expiries?.map((e: string) => <option key={e} value={e}>{e}</option>)}
        </select>
      </div>
      <div className="flex-1 overflow-auto">
        <OptionChainTable rows={(chain?.strikes || []) as any} atmStrike={chain?.atm_strike || 0} />
      </div>
    </div>
  );
}

export function LaunchpadWatchlistHeatmapPanel({ panel }: PanelProps) {
  const t = useT();
  const [activeWlId, setActiveWlId] = useState<string>("");
  const selectedMarket = useSettingsStore(s => s.selectedMarket);
  const ticksByToken = useQuotesStore(s => s.ticksByToken);

  const { data: watchlists } = useQuery({
    queryKey: ["watchlists"],
    queryFn: fetchWatchlists
  });

  const activeWl = useMemo(() => {
    const safe = Array.isArray(watchlists) ? watchlists : [];
    return safe.find(w => w.id === activeWlId) || safe[0];
  }, [watchlists, activeWlId]);

  useEffect(() => {
    if (activeWl && !activeWlId) setActiveWlId(activeWl.id);
  }, [activeWl, activeWlId]);

  const heatmapData = useMemo(() =>
    activeWl?.symbols.map(s => {
      const live = ticksByToken[`${selectedMarket}:${s}`];
      return {
        ticker: s,
        changePct: live?.change_pct || 0,
        value: 100,
        price: live?.ltp || 0
      };
    }) || []
  , [activeWl, ticksByToken, selectedMarket]);

  if (!activeWl) return <div className="p-4 text-[10px] text-terminal-muted animate-pulse">{t("LOADING HEATMAP...")}</div>;

  return (
    <div className="flex h-full flex-col p-1 overflow-hidden">
      <div className="flex items-center justify-between mb-1">
        <select
          className="bg-terminal-bg text-[9px] border border-terminal-border rounded px-1 outline-none"
          value={activeWlId}
          onChange={(e) => setActiveWlId(e.target.value)}
        >
          {watchlists?.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>
      <div className="flex-1 min-h-0 bg-terminal-panel/20 rounded">
        <HeatmapView
          data={heatmapData}
          width={300}
          height={200}
          sizeBy="equal"
        />
      </div>
    </div>
  );
}

export function LaunchpadSectorRotationPanel({ panel }: PanelProps) {
  return (
    <div className="flex h-full flex-col">
      <SectorRotationMap width="100%" height="100%" defaultBenchmark="SPY" />
    </div>
  );
}

export function LaunchpadYieldCurvePanel(_: PanelProps) {
  const t = useT();
  const { data, isLoading } = useQuery({
    queryKey: ["launchpad", "yield-curve"],
    queryFn: () => fetchYieldCurve(),
    staleTime: 300_000
  });

  if (isLoading) return <div className="flex h-full items-center justify-center text-[10px] text-terminal-muted animate-pulse">{t("LOADING CURVE...")}</div>;

  return (
    <div className="h-full flex flex-col p-2">
      <div className="flex-grow min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data?.data}>
            <XAxis dataKey="label" fontSize={8} stroke="#4B5563" tickLine={false} axisLine={false} />
            <YAxis hide domain={['dataMin - 0.2', 'dataMax + 0.2']} />
            <Tooltip
              contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', fontSize: '10px' }}
            />
            <Area type="monotone" dataKey="yield" name={t("yield")} stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.1} strokeWidth={2} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-1">
        <div className="rounded border border-terminal-border bg-terminal-bg p-1 text-center">
          <div className="text-[8px] uppercase text-terminal-muted">2Y</div>
          <div className="text-[10px] font-mono text-terminal-text">{((y) => (y != null ? `${y.toFixed(2)}%` : "--"))((data?.data || []).find(d => d.label === "2Y")?.yield)}</div>
        </div>
        <div className="rounded border border-terminal-border bg-terminal-bg p-1 text-center">
          <div className="text-[8px] uppercase text-terminal-muted">10Y</div>
          <div className="text-[10px] font-mono text-terminal-text">{((y) => (y != null ? `${y.toFixed(2)}%` : "--"))((data?.data || []).find(d => d.label === "10Y")?.yield)}</div>
        </div>
        <div className={`rounded border border-terminal-border bg-terminal-bg p-1 text-center ${Number(data?.spreads?.["2s10s"]) < 0 ? "border-terminal-neg/40" : ""}`}>
          <div className="text-[8px] uppercase text-terminal-muted">2s10s</div>
          <div className={`text-[10px] font-mono ${Number(data?.spreads?.["2s10s"]) < 0 ? "text-terminal-neg" : "text-terminal-pos"}`}>
            {data?.spreads?.["2s10s"] != null ? `${data.spreads["2s10s"].toFixed(3)}%` : "--"}
          </div>
        </div>
      </div>
      {data?.mock ? <div className="mt-1 text-center text-[8px] uppercase text-terminal-warn">{t("Sample data — configure FRED")}</div> : null}
    </div>
  );
}

function useJkListNavigation<T>(rows: T[]) {
  const [selected, setSelected] = useState(0);
  useEffect(() => {
    if (selected >= rows.length) setSelected(Math.max(0, rows.length - 1));
  }, [rows.length, selected]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() === "j") {
      event.preventDefault();
      setSelected((v) => Math.min(rows.length - 1, v + 1));
    } else if (event.key.toLowerCase() === "k") {
      event.preventDefault();
      setSelected((v) => Math.max(0, v - 1));
    }
  };
  return { selected, setSelected, onKeyDown };
}

export function LaunchpadChartPanel({ panel }: PanelProps) {
  const t = useT();
  const symbol = (panel.symbol || "RELIANCE").toUpperCase();
  const range = ["1mo", "3mo", "6mo", "1y", "5y"].includes(String(panel.props?.range)) ? String(panel.props?.range) : "3mo";
  const dateRange = panel.props?.dateRange as WorkspaceGroupContext["dateRange"];
  const history = useStockHistory(symbol, dateRange?.from ? "5y" : range, "1d");
  // The instrument's own listing currency (RELIANCE is INR even on a US desk); the
  // history payload's currency is derived from the desk market and is only a fallback.
  const instrument = useStock(symbol);
  const sourceCurrency = instrument.data?.classification?.currency || instrument.data?.currency || history.data?.currency;
  const data = (history.data?.data ?? []).filter((row) => withinDateRange(row.t, dateRange));
  const linkGroup =
    panel.linkGroup === "red" || panel.linkGroup === "blue" || panel.linkGroup === "green" || panel.linkGroup === "yellow"
      ? panel.linkGroup
      : panel.linked === false
        ? "none"
        : "red";
  return (
    <div className="h-full p-1">
      <p className="text-xs text-terminal-muted">{t("Source currency: {currency}", { currency: sourceCurrency || t("unavailable") })}{panel.props?.reportingCurrency && panel.props.reportingCurrency !== sourceCurrency ? t(" · Requested {currency}; conversion unavailable", { currency: String(panel.props.reportingCurrency) }) : ""}{dateRange?.from || dateRange?.to ? t(" · Filtered to group dates within available history") : ""}</p>
      <div className="h-[calc(100%-24px)] rounded border border-terminal-border bg-terminal-bg p-1">
        <TradingChart
          ticker={symbol}
          data={data}
          mode="candles"
          timeframe="1D"
          panelId={panel.id}
          compact
          crosshairSyncGroupId={linkGroup === "none" ? `solo-${panel.id}` : `launchpad-linked-${linkGroup}`}
        />
      </div>
    </div>
  );
}

export function LaunchpadWatchlistPanel(_: PanelProps) {
  const t = useT();
  const navigate = useNavigate();
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const { subscribe, unsubscribe, connectionState } = useQuotesStream(selectedMarket);
  const ticksByToken = useQuotesStore((s) => s.ticksByToken);
  const watchlist = useQuery({ queryKey: ["launchpad", "watchlist"], queryFn: fetchWatchlist, staleTime: 30_000, refetchInterval: 60_000 });
  const rows = (watchlist.data ?? []) as WatchlistItem[];
  const nav = useJkListNavigation(rows);

  useEffect(() => {
    const symbols = rows.map((row) => row.ticker).filter(Boolean);
    if (!symbols.length) return;
    subscribe(symbols);
    return () => unsubscribe(symbols);
  }, [rows, subscribe, unsubscribe]);

  return (
    <div className="h-full overflow-auto p-2" tabIndex={0} onKeyDown={nav.onKeyDown}>
      <div className="mb-1 flex items-center justify-between text-[10px] uppercase text-terminal-muted">
        <span>{t("{market} feed: {state}", { market: selectedMarket, state: t(connectionState) })}</span>
        <span>{t("{count} symbols", { count: rows.length })}</span>
      </div>
      {watchlist.isLoading ? <p role="status" className="p-3 text-sm">{t("Loading watchlist…")}</p> : watchlist.isError ? <p role="alert" className="p-3 text-sm text-terminal-neg">{t("Could not load watchlist.")} <button className="underline" onClick={() => void watchlist.refetch()}>{t("Retry")}</button></p> : !rows.length ? <p className="p-3 text-sm text-terminal-muted">{t("Your watchlist is empty. Add instruments from the Watchlist page.")}</p> : null}
      <div className="space-y-1">
        {rows.map((row, idx) => (
          <button
            key={row.id}
            type="button"
            onClick={() => navigate(`/equity/stocks?ticker=${encodeURIComponent(row.ticker)}`)}
            className={`grid w-full grid-cols-4 rounded border px-2 py-1 text-left text-xs ${
              idx === nav.selected ? "border-terminal-accent bg-terminal-accent/10" : "border-terminal-border bg-terminal-bg"
            }`}
          >
            <div className="ot-type-data text-terminal-text">{row.ticker}</div>
            <div className="truncate text-terminal-muted">{row.watchlist_name}</div>
            <div className="text-right ot-type-data text-terminal-text">
              {Number(ticksByToken[`${selectedMarket}:${row.ticker}`]?.ltp ?? NaN).toFixed(2).replace("NaN", "--")}
            </div>
            <div
              className={`text-right ot-type-data ${
                Number(ticksByToken[`${selectedMarket}:${row.ticker}`]?.change_pct ?? 0) >= 0 ? "text-terminal-pos" : "text-terminal-neg"
              }`}
            >
              {Number(ticksByToken[`${selectedMarket}:${row.ticker}`]?.change_pct ?? NaN).toFixed(2).replace("NaN", "--")}%
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export function LaunchpadNewsFeedPanel({ panel }: PanelProps) {
  const t = useT();
  const symbol = (panel.symbol || "RELIANCE").toUpperCase();
  const news = useQuery({
    queryKey: ["launchpad", "news", symbol],
    queryFn: () => fetchNewsByTicker(symbol, 25),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const rows = news.data ?? [];
  const nav = useJkListNavigation(rows);

  return (
    <div className="h-full overflow-auto p-2" tabIndex={0} onKeyDown={nav.onKeyDown}>
      <div className="mb-1 text-[10px] uppercase text-terminal-muted">{t("{symbol} news · j/k navigation", { symbol })}</div>
      {news.isLoading ? <div className="text-xs text-terminal-muted">{t("Loading news…")}</div> : null}
      {news.isError ? <div className="text-xs text-terminal-neg">{t("News feed unavailable.")}</div> : null}
      {!news.isLoading && !news.isError && !rows.length ? <div className="text-xs text-terminal-muted">{t("No recent news for {symbol}.", { symbol })}</div> : null}
      <div className="space-y-1">
        {rows.map((row, idx) => (
          <a
            key={`${row.id}-${row.published_at ?? idx}`}
            href={row.url}
            target="_blank"
            rel="noreferrer"
            className={`block rounded border px-2 py-1 text-xs ${idx === nav.selected ? "border-terminal-accent bg-terminal-accent/10" : "border-terminal-border bg-terminal-bg"}`}
          >
            <div className="truncate text-terminal-text">{row.title}</div>
            <div className="truncate text-[10px] text-terminal-muted">{row.source}</div>
          </a>
        ))}
      </div>
    </div>
  );
}

export function LaunchpadOrderBookPanel({ panel }: PanelProps) {
  const symbol = (panel.symbol || "RELIANCE").toUpperCase();
  const selectedMarket = useSettingsStore((state) => state.selectedMarket);
  return (
    <div className="h-full p-2">
      <OrderBookPanel symbol={symbol} market={selectedMarket} compact className="h-full" />
    </div>
  );
}

export function LaunchpadTickerDetailPanel({ panel }: PanelProps) {
  const t = useT();
  const symbol = (panel.symbol || "RELIANCE").toUpperCase();
  const stock = useStock(symbol);
  const row = stock.data;
  return (
    <div className="h-full p-2 text-xs">
      <div className="rounded border border-terminal-border bg-terminal-bg p-2">
        <div className="ot-type-label text-terminal-muted">{t("Symbol")}</div>
        <div className="ot-type-data text-terminal-text">{symbol}</div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("Price")}</div><div className="ot-type-data text-terminal-text">{Number(row?.current_price ?? 0).toLocaleString()}</div></div>
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("Chg%")}</div><div className={Number(row?.change_pct ?? 0) >= 0 ? "text-terminal-pos ot-type-data" : "text-terminal-neg ot-type-data"}>{Number(row?.change_pct ?? 0).toFixed(2)}%</div></div>
      </div>
    </div>
  );
}

export function LaunchpadScreenerResultsPanel(_: PanelProps) {
  const t = useT();
  const tickers = useQuery({ queryKey: ["launchpad", "top-tickers"], queryFn: fetchTopBarTickers, staleTime: 60_000, refetchInterval: 60_000 });
  const rows = tickers.data?.items ?? [];
  const nav = useJkListNavigation(rows);
  return (
    <div className="h-full overflow-auto p-2" tabIndex={0} onKeyDown={nav.onKeyDown}>
      <div className="mb-1 text-[10px] uppercase text-terminal-muted">{t("Top movers proxy")}</div>
      <div className="space-y-1">
        {rows.map((row, idx) => (
          <div key={row.key} className={`grid grid-cols-3 rounded border px-2 py-1 text-xs ${idx === nav.selected ? "border-terminal-accent bg-terminal-accent/10" : "border-terminal-border bg-terminal-bg"}`}>
            <div className="text-terminal-text">{row.symbol}</div>
            <div className="text-right ot-type-data text-terminal-muted">{row.price == null ? "NA" : Number(row.price).toFixed(2)}</div>
            <div className={`text-right ot-type-data ${Number(row.change_pct ?? 0) >= 0 ? "text-terminal-pos" : "text-terminal-neg"}`}>{row.change_pct == null ? "NA" : `${Number(row.change_pct).toFixed(2)}%`}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LaunchpadAlertsPanel(_: PanelProps) {
  const t = useT();
  const alerts = useQuery({ queryKey: ["launchpad", "alerts"], queryFn: fetchAlerts, staleTime: 30_000, refetchInterval: 60_000 });
  const rows = ((alerts.data ?? []) as AlertRule[]).filter((r) => (r.status || "active") !== "deleted");
  const nav = useJkListNavigation(rows);
  return (
    <div className="h-full overflow-auto p-2" tabIndex={0} onKeyDown={nav.onKeyDown}>
      <div className="space-y-1">
        {rows.map((row, idx) => (
          <div key={row.id} className={`rounded border px-2 py-1 text-xs ${idx === nav.selected ? "border-terminal-accent bg-terminal-accent/10" : "border-terminal-border bg-terminal-bg"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-terminal-text">{row.ticker}</span>
              <span className="text-terminal-muted uppercase">{row.alert_type}</span>
            </div>
            <div className="truncate text-terminal-muted">{row.condition}</div>
          </div>
        ))}
        {alerts.isLoading ? <p role="status" className="p-3 text-sm">{t("Loading alerts…")}</p> : alerts.isError ? <p role="alert" className="p-3 text-sm text-terminal-neg">{t("Could not load alerts.")} <button className="underline" onClick={() => void alerts.refetch()}>{t("Retry")}</button></p> : !rows.length ? <p className="p-3 text-sm text-terminal-muted">{t("No active alerts. Create a rule from the Alerts page to monitor a change.")}</p> : null}
      </div>
    </div>
  );
}

export function LaunchpadPortfolioSummaryPanel(_: PanelProps) {
  const t = useT();
  const portfolio = useQuery({ queryKey: ["launchpad", "portfolio"], queryFn: fetchPortfolio, staleTime: 30_000, refetchInterval: 60_000 });
  const summary = portfolio.data?.summary;
  return (
    <div className="h-full p-2 text-xs">
      <div className="grid grid-cols-1 gap-2">
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("Total Value")}</div><div className="ot-type-data text-terminal-text">{summary?.total_value == null ? "NA" : Number(summary.total_value).toLocaleString()}</div></div>
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("Total Cost")}</div><div className="ot-type-data text-terminal-text">{summary?.total_cost == null ? "NA" : Number(summary.total_cost).toLocaleString()}</div></div>
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("Overall PnL")}</div><div className={`${Number(summary?.overall_pnl ?? 0) >= 0 ? "text-terminal-pos" : "text-terminal-neg"} ot-type-data`}>{summary?.overall_pnl == null ? "NA" : Number(summary.overall_pnl).toLocaleString()}</div></div>
      </div>
    </div>
  );
}

export function LaunchpadHeatmapPanel(_: PanelProps) {
  const t = useT();
  const sector = useQuery({ queryKey: ["launchpad", "sector-allocation"], queryFn: fetchSectorAllocation, staleTime: 60_000, refetchInterval: 120_000 });
  const rows = sector.data?.sectors ?? [];
  const max = Math.max(...rows.map((r) => r.weight_pct), 1);
  return (
    <div className="h-full overflow-auto p-2">
      {!rows.length ? <div className="text-xs text-terminal-muted">{t("No sector data.")}</div> : null}
      <div className="space-y-1">
        {rows.slice(0, 12).map((row) => (
          <div key={row.sector} className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-terminal-text">{t(row.sector)}</span>
              <span className="ot-type-data text-terminal-muted">{row.weight_pct.toFixed(2)}%</span>
            </div>
            <div className="h-2 rounded bg-[#1A2332]">
              <div className="h-2 rounded bg-terminal-accent/60" style={{ width: `${(row.weight_pct / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LaunchpadMarketPulsePanel(_: PanelProps) {
  const t = useT();
  const status = useQuery({ queryKey: ["launchpad", "market-status"], queryFn: fetchMarketStatus, staleTime: 10_000, refetchInterval: 15_000 });
  const payload = (status.data ?? {}) as Record<string, unknown>;
  const rows = [
    { label: "NIFTY", value: payload.nifty50, change: payload.nifty50Pct },
    { label: "SENSEX", value: payload.sensex, change: payload.sensexPct },
    { label: "S&P 500", value: payload.sp500, change: payload.sp500Pct },
    { label: "NIKKEI", value: payload.nikkei225, change: payload.nikkei225Pct },
  ];
  return (
    <div className="h-full p-2">
      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="grid grid-cols-3 rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs">
            <div className="text-terminal-accent">{t(row.label)}</div>
            <div className="text-right ot-type-data text-terminal-text">{Number(row.value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}</div>
            <div className={`text-right ot-type-data ${Number(row.change ?? 0) >= 0 ? "text-terminal-pos" : "text-terminal-neg"}`}>{row.change == null ? "NA" : `${Number(row.change).toFixed(2)}%`}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LaunchpadFundamentalsPanel({ panel }: PanelProps) {
  const t = useT();
  const symbol = (panel.symbol || "AAPL").toUpperCase();
  const stock = useStock(symbol);
  return (
    <div className="h-full p-2 text-xs">
      <div className="rounded border border-terminal-border bg-terminal-bg p-2">
        <div className="text-terminal-muted">{t("Company")}</div>
        <div className="text-terminal-text">{stock.data?.company_name || symbol}</div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("Mkt Cap")}</div><div className="ot-type-data text-terminal-text">{Number(stock.data?.market_cap ?? 0).toLocaleString()}</div></div>
        <div className="rounded border border-terminal-border bg-terminal-bg p-2"><div className="text-terminal-muted">{t("P/E")}</div><div className="ot-type-data text-terminal-text">{Number(stock.data?.pe ?? 0).toFixed(2)}</div></div>
      </div>
    </div>
  );
}

export function LaunchpadHotKeyTradingPanel(_: PanelProps) {
  return <HotKeyPanel className="h-full border-0 rounded-none bg-transparent p-0 shadow-none" />;
}
