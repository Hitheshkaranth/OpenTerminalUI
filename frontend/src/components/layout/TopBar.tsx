import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { fetchCryptoSearch, searchSymbols, type SearchSymbolItem } from "../../api/client";
import { CountryFlag } from "../common/CountryFlag";
import { NotificationBell } from "../notifications/NotificationBell";
import { useNavigationHistory } from "../../hooks/useNavigationHistory";
import { inferRecentSecurityAssetClass, inferRecentSecurityMarket, useRecentSecurities } from "../../hooks/useRecentSecurities";
import { useMarketStatus, useTopBarTickers } from "../../hooks/useStocks";
import { useQuotesStore } from "../../realtime/useQuotesStream";
import { useSettingsStore } from "../../store/settingsStore";
import { useStockStore } from "../../store/stockStore";
import { useLanguageStore, useT } from "../../i18n";
import { NAV_SECTIONS } from "./navConfig";

const NAV_LABEL_BY_PATH = new Map(NAV_SECTIONS.flatMap((section) => section.items.map((item) => [item.to, item.label] as const)));
import { COUNTRY_MARKETS } from "../../types";
import type { CountryCode, MarketCode } from "../../types";

type DisplayCurrency = "INR" | "USD";

const COUNTRY_FLAGS: Record<CountryCode, string> = {
  IN: "🇮🇳",
  US: "🇺🇸",
};

const COUNTRY_DEFAULT_MARKET: Record<CountryCode, MarketCode> = {
  IN: "NSE",
  US: "NASDAQ",
};

type TopBarProps = {
  hideTickerLoader?: boolean;
  hideMarketMarquee?: boolean;
};

const BRAND_ICON_SRC = "/favicon.png";

export function TopBar({ hideTickerLoader = false, hideMarketMarquee = false }: TopBarProps) {
  const t = useT();
  const language = useLanguageStore((s) => s.language);
  const setLanguage = useLanguageStore((s) => s.setLanguage);
  const navigate = useNavigate();
  const location = useLocation();
  const setTicker = useStockStore((s) => s.setTicker);
  const load = useStockStore((s) => s.load);
  const stock = useStockStore((s) => s.stock);
  const ticker = useStockStore((s) => s.ticker);
  const selectedCountry = useSettingsStore((s) => s.selectedCountry);
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const displayCurrency = useSettingsStore((s) => s.displayCurrency);
  const themeVariant = useSettingsStore((s) => s.themeVariant);
  const setThemeVariant = useSettingsStore((s) => s.setThemeVariant);
  const setSelectedCountry = useSettingsStore((s) => s.selectedCountry === "IN" ? s.setSelectedCountry : s.setSelectedCountry); // keep store reactive
  const setSelectedMarket = useSettingsStore((s) => s.setSelectedMarket);
  const setDisplayCurrency = useSettingsStore((s) => s.setDisplayCurrency);
  const { addRecent } = useRecentSecurities();
  const { breadcrumbs } = useNavigationHistory({ autoTrack: true });

  const { data: polledStatus } = useMarketStatus();
  const realtimeStatus = useQuotesStore((s) => s.marketStatus);
  const { data: topBarTickers } = useTopBarTickers();

  const [query, setQuery] = useState(ticker);
  const [results, setResults] = useState<SearchSymbolItem[]>([]);
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchRequestRef = useRef(0);
  const suppressSuggestionsRef = useRef(false);
  const marketsForCountry = COUNTRY_MARKETS[selectedCountry];

  const statusPayload = (realtimeStatus || polledStatus) as {
    error?: string;
    marketState?: Array<{ marketStatus?: string; tradeDate?: string }>;
    nifty50?: number | null;
    sensex?: number | null;
    inrUsd?: number | null;
    usdInr?: number | null;
    sp500?: number | null;
    nikkei225?: number | null;
    hangseng?: number | null;
    nifty50Pct?: number | null;
    sensexPct?: number | null;
    usdInrPct?: number | null;
    sp500Pct?: number | null;
    nikkei225Pct?: number | null;
    hangsengPct?: number | null;
    fallbackEnabled?: boolean;
    source?: { nseIndices?: boolean };
  } | undefined;
  const marketError = statusPayload?.error;
  const nifty50 = typeof statusPayload?.nifty50 === "number" ? statusPayload.nifty50 : null;
  const sensex = typeof statusPayload?.sensex === "number" ? statusPayload.sensex : null;
  const inrUsd = typeof statusPayload?.inrUsd === "number" ? statusPayload.inrUsd : null;
  const usdInr = typeof statusPayload?.usdInr === "number" ? statusPayload.usdInr : null;
  const sp500 = typeof statusPayload?.sp500 === "number" ? statusPayload.sp500 : null;
  const nikkei225 = typeof statusPayload?.nikkei225 === "number" ? statusPayload.nikkei225 : null;
  const hangseng = typeof statusPayload?.hangseng === "number" ? statusPayload.hangseng : null;
  const nifty50Pct = typeof statusPayload?.nifty50Pct === "number" ? statusPayload.nifty50Pct : null;
  const sensexPct = typeof statusPayload?.sensexPct === "number" ? statusPayload.sensexPct : null;
  const usdInrPct = typeof statusPayload?.usdInrPct === "number" ? statusPayload.usdInrPct : null;
  const sp500Pct = typeof statusPayload?.sp500Pct === "number" ? statusPayload.sp500Pct : null;
  const nikkei225Pct = typeof statusPayload?.nikkei225Pct === "number" ? statusPayload.nikkei225Pct : null;
  const hangsengPct = typeof statusPayload?.hangsengPct === "number" ? statusPayload.hangsengPct : null;
  const hasIndexData = nifty50 !== null || sensex !== null;
  const hasGlobalData = sp500 !== null || nikkei225 !== null || hangseng !== null;
  const hasFxData = usdInr !== null || inrUsd !== null;
  const isFallback = Boolean(statusPayload?.fallbackEnabled) || !statusPayload?.source?.nseIndices;
  const marketStateLabel = String(statusPayload?.marketState?.[0]?.marketStatus || "").toUpperCase();
  const feedStateLabel = !hasIndexData
    ? "OFFLINE"
    : marketStateLabel === "CLOSE"
    ? "CLOSED"
    : isFallback
    ? "FALLBACK"
    : "LIVE";
  const backendHealthLabel = hasGlobalData && hasFxData ? "stream ok" : "partial feed";

  const formatIndex = (value: number | null) => {
    if (value === null) return "0.00"; // Should not happen with backend fallbacks
    return value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  };
  const formatFx = (value: number | null) => {
    if (value === null) return "83.15";
    return value.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 });
  };
  const formatGlobalIndex = (value: number | null) => {
    if (value === null) return "0.00";
    return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  };
  const formatPct = (value: number | null) => {
    const val = value ?? 0;
    const sign = val > 0 ? "+" : "";
    return `${sign}${val.toFixed(2)}%`;
  };
  const pctClass = (value: number | null) => {
    const val = value ?? 0;
    return val >= 0 ? "text-terminal-pos" : "text-terminal-neg";
  };
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collapsedBreadcrumbs = useMemo(() => {
    if (breadcrumbs.length <= 5) return breadcrumbs;
    return [
      breadcrumbs[0],
      breadcrumbs[1],
      { label: "...", path: breadcrumbs[breadcrumbs.length - 2]?.path || breadcrumbs[0].path },
      ...breadcrumbs.slice(-2),
    ];
  }, [breadcrumbs]);

  useEffect(() => {
    setQuery(ticker);
  }, [ticker]);

  useEffect(() => {
    const normalizedTicker = ticker.trim().toUpperCase();
    if (!normalizedTicker) return;

    const resolvedSymbol = String(stock?.ticker || stock?.symbol || "").trim().toUpperCase();
    if (resolvedSymbol && resolvedSymbol !== normalizedTicker) return;

    addRecent(
      normalizedTicker,
      stock?.company_name || normalizedTicker,
      inferRecentSecurityAssetClass(normalizedTicker, stock?.exchange),
      inferRecentSecurityMarket(stock?.country_code || selectedCountry, stock?.exchange || selectedMarket),
      typeof stock?.current_price === "number" ? stock.current_price : undefined,
      typeof stock?.change_pct === "number" ? stock.change_pct : undefined,
    );
  }, [
    addRecent,
    selectedCountry,
    selectedMarket,
    stock?.change_pct,
    stock?.company_name,
    stock?.country_code,
    stock?.current_price,
    stock?.exchange,
    stock?.symbol,
    stock?.ticker,
    ticker,
  ]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const editing =
        tag === "input" || tag === "textarea" || tag === "select" || Boolean(target?.isContentEditable);

      if (event.key === "/" && !editing) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if ((event.key === "m" || event.key === "M") && !editing) {
        event.preventDefault();
        navigate("/equity/portfolio");
        return;
      }
      if (event.key === "Escape") {
        if (results.length > 0) {
          setResults([]);
          setIsSuggestionsOpen(false);
          return;
        }
        if (editing && tag === "input") {
          const inputEl = target as HTMLInputElement;
          inputEl.blur();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, results.length]);

  useEffect(() => {
    if (!marketsForCountry.includes(selectedMarket)) {
      setSelectedMarket(COUNTRY_DEFAULT_MARKET[selectedCountry]);
    }
  }, [marketsForCountry, selectedCountry, selectedMarket, setSelectedMarket]);

  const doSearch = useCallback(async (q: string) => {
    if (suppressSuggestionsRef.current) {
      setResults([]);
      setIsSuggestionsOpen(false);
      return;
    }
    if (q.length < 2) {
      setResults([]);
      setIsSuggestionsOpen(false);
      return;
    }
    const requestId = ++searchRequestRef.current;
    try {
      const [equityRes, cryptoRes] = await Promise.all([searchSymbols(q, selectedMarket), fetchCryptoSearch(q)]);
      const merged = [...equityRes, ...cryptoRes];
      const seen = new Set<string>();
      const res = merged.filter((item) => {
        const key = `${(item.ticker || "").toUpperCase()}::${(item.name || "").toUpperCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (requestId !== searchRequestRef.current || suppressSuggestionsRef.current) {
        return;
      }
      setResults(res);
      setIsSuggestionsOpen(res.length > 0);
    } catch {
      if (requestId === searchRequestRef.current) {
        setResults([]);
        setIsSuggestionsOpen(false);
      }
    }
  }, [selectedMarket]);

  const handleLoad = useCallback(async () => {
    setResults([]);
    setIsSuggestionsOpen(false);
    try {
      await load();
    } catch {
      // Stock store handles errors internally
    }
  }, [load]);

  const selectTicker = useCallback((value: string | SearchSymbolItem) => {
    const item = typeof value === "string" ? null : value;
    const symbol = (typeof value === "string" ? value : value.ticker).trim().toUpperCase();
    if (!symbol) return;
    suppressSuggestionsRef.current = true;
    searchRequestRef.current += 1;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setResults([]);
    setIsSuggestionsOpen(false);
    setQuery(symbol);
    setTicker(symbol);
    // Keep a ?ticker= / ?symbol= deep link in step with the loaded symbol; otherwise the layout
    // re-applies the stale URL value and a reload or shared link shows the previous symbol.
    const params = new URLSearchParams(location.search);
    const urlKey = params.has("ticker") ? "ticker" : params.has("symbol") ? "symbol" : null;
    if (urlKey && (params.get(urlKey) || "").trim().toUpperCase() !== symbol) {
      params.set(urlKey, symbol);
      navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash });
    }
    addRecent(
      symbol,
      item?.name || symbol,
      inferRecentSecurityAssetClass(symbol, item?.exchange),
      inferRecentSecurityMarket(item?.country_code || selectedCountry, item?.exchange || selectedMarket),
    );
    void handleLoad();
  }, [addRecent, handleLoad, location.hash, location.pathname, location.search, navigate, selectedCountry, selectedMarket, setTicker]);
  const safeTicker = (ticker || "NIFTY").toUpperCase();

  return (
    <div className="relative z-20 border-b border-terminal-border bg-terminal-panel">
<div className="relative flex items-center gap-2 overflow-x-auto px-3 py-1.5" role="banner">
          <Link
            to="/"
            className="inline-flex h-7 items-center rounded border border-terminal-border bg-terminal-panel px-1.5"
            aria-label={t("OpenTerminalUI Home")}
            title={t("Home")}
          >
            <img src={BRAND_ICON_SRC} alt="OpenTerminalUI" className="h-5 w-5 object-contain" />
          </Link>
          <nav className="flex shrink-0 items-center gap-2" aria-label={t("Main navigation")}>
            <Link className="rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text" to="/" title={t("Home")}>
              {t("HOME")}
            </Link>
            <Link className="rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text" to="/equity/screener" title={t("Equity Screener")}>
              {t("SCREENER")}
            </Link>
            <Link className="rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text" to="/equity/compare" title={t("Compare Stocks")}>
              {t("COMPARE")}
            </Link>
            <Link className="rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text" to={`/fno/heatmap?symbol=${encodeURIComponent(safeTicker)}`} title={t("Greeks Heatmap")}>
              {t("HEATMAP")}
            </Link>
            <Link className="rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text" to={`/fno?symbol=${encodeURIComponent(safeTicker)}`} title={t("F&O Options Chain")}>
              F&O <span aria-hidden="true">→</span>
            </Link>
          </nav>
        {!hideTickerLoader ? (
          <div className="ml-2 flex min-w-0 flex-[1.4] items-center gap-1 md:min-w-[280px] xl:min-w-[320px] 2xl:min-w-[460px]">
            <input
              ref={searchInputRef}
              className="w-full rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs outline-none focus:border-terminal-accent"
              placeholder={t("Search {market} symbol ( / )", { market: selectedMarket })}
              value={query}
              onChange={(e) => {
                const next = e.target.value.toUpperCase();
                suppressSuggestionsRef.current = false;
                setQuery(next);
                setIsSuggestionsOpen(next.length >= 2);
                if (debounceRef.current) clearTimeout(debounceRef.current);
                debounceRef.current = setTimeout(() => {
                  void doSearch(next);
                }, 300);
              }}
              onFocus={() => {
                if (results.length > 0 && query.length >= 2) {
                  setIsSuggestionsOpen(true);
                }
              }}
              onBlur={() => {
                setTimeout(() => setIsSuggestionsOpen(false), 120);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  selectTicker(query);
                }
                if (e.key === "Escape") {
                  setResults([]);
                  setIsSuggestionsOpen(false);
                }
              }}
              aria-label={t("Search {market} symbol", { market: selectedMarket })}
              aria-autocomplete="list"
              aria-controls="symbol-search-results"
              aria-expanded={isSuggestionsOpen}
              aria-haspopup="listbox"
            />
            <button
              className="rounded bg-terminal-accent px-2 py-1 text-xs font-medium text-black"
              onClick={() => {
                selectTicker(query);
              }}
              aria-label={t("Load {symbol} symbol", { symbol: query || t("selected") })}
            >
              {t("Load")}
            </button>
          </div>
        ) : null}
        <div className="flex shrink-0 items-center gap-1 border-l border-terminal-border pl-2">
          <select
            className="w-[88px] rounded border border-terminal-border bg-terminal-bg px-1 py-1 text-[11px] uppercase text-terminal-text outline-none"
            value={selectedCountry}
            onChange={(e) => setSelectedCountry(e.target.value as CountryCode)}
            aria-label={t("Select country")}
            title={t("Select country")}
          >
            <option value="IN">{COUNTRY_FLAGS.IN} IN</option>
            <option value="US">{COUNTRY_FLAGS.US} US</option>
          </select>
          <select
            className="w-[86px] rounded border border-terminal-border bg-terminal-bg px-1 py-1 text-[11px] uppercase text-terminal-text outline-none"
            value={selectedMarket}
            onChange={(e) => setSelectedMarket(e.target.value as MarketCode)}
            aria-label={t("Select market")}
            title={t("Select market")}
          >
            {marketsForCountry.map((market) => (
              <option key={market} value={market}>
                {market}
              </option>
            ))}
          </select>
        </div>
        <div className="flex shrink-0 items-center gap-1 border-l border-terminal-border pl-2">
          <select
            className="w-[72px] rounded border border-terminal-border bg-terminal-bg px-1 py-1 text-[11px] uppercase text-terminal-text outline-none"
            value={displayCurrency}
            onChange={(e) => setDisplayCurrency(e.target.value as DisplayCurrency)}
            title={t("Display currency")}
            aria-label={t("Display currency")}
          >
            <option value="INR">INR</option>
            <option value="USD">USD</option>
          </select>
        </div>
        <div className="hidden shrink-0 items-center gap-1 border-l border-terminal-border pl-2 text-[11px] uppercase tracking-wide text-terminal-muted 2xl:inline-flex">
          <CountryFlag countryCode={selectedCountry} size="sm" />
          <span>{selectedMarket}</span>
        </div>
        <NotificationBell />
        <Link
          to="/"
          className="hidden h-7 shrink-0 items-center border-l border-terminal-border pl-2 2xl:inline-flex"
          aria-label="OpenTerminalUI Home (Top Right)"
          title="OpenTerminalUI"
        >
          <img src={BRAND_ICON_SRC} alt="OpenTerminalUI" className="h-5 w-5 object-contain" />
        </Link>
        {!hideTickerLoader && isSuggestionsOpen && results.length > 0 && (
          <div id="symbol-search-results" className="absolute left-3 right-3 top-10 z-10 max-h-72 overflow-auto rounded border border-terminal-border bg-terminal-panel" role="listbox" aria-label={t("Symbol search results")}>
            {results.map((item) => (
              <button
                key={`${item.ticker}:${item.name}`}
                className="block w-full border-b border-terminal-border px-3 py-2 text-left text-sm hover:bg-terminal-bg"
                role="option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectTicker(item);
                }}
                onClick={() => {
                  selectTicker(item);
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
        <div className="relative flex shrink-0 items-center border-l border-terminal-border pl-2">
          <button
            className="rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text"
            aria-label={t("Change theme. Current: {theme}", { theme: themeVariant })}
            title={t("Toggle theme")}
            onClick={() => {
              if (themeVariant === "terminal-noir") {
                setThemeVariant("classic-bloomberg");
              } else if (themeVariant === "classic-bloomberg") {
                setThemeVariant("light-desk");
              } else {
                setThemeVariant("terminal-noir");
              }
            }}
          >
            {themeVariant === "terminal-noir" ? "🌙" : themeVariant === "classic-bloomberg" ? "📊" : "☀️"}
          </button>
          <button
            type="button"
            className="ml-1 rounded border border-terminal-border px-2 py-1 text-[11px] text-terminal-muted hover:text-terminal-text"
            aria-label={t("Change language. Current: {language}", { language: language === "zh" ? "中文" : "English" })}
            title={t("Switch language")}
            onClick={() => setLanguage(language === "zh" ? "en" : "zh")}
          >
            {language === "zh" ? "EN" : "中文"}
          </button>
        </div>
      </div>
      <div className="border-t border-terminal-border/60 px-3 py-1">
        <div className="flex flex-wrap items-center gap-1 text-[10px] uppercase tracking-[0.12em]">
          {collapsedBreadcrumbs.map((crumb, index) => {
            const isCurrent = index === collapsedBreadcrumbs.length - 1;
            const isEllipsis = crumb.label === "...";
            const crumbText = isEllipsis || crumb.literal ? crumb.label : t(NAV_LABEL_BY_PATH.get(crumb.path.split("?")[0]) ?? crumb.label);
            return (
              <span key={`${crumb.path}:${index}`} className="inline-flex items-center gap-1">
                {isEllipsis ? (
                  <span className="text-terminal-muted/80">{crumb.label}</span>
                ) : isCurrent ? (
                  <span className="text-terminal-text">{crumbText}</span>
                ) : (
                  <button
                    type="button"
                    className="text-terminal-muted hover:text-terminal-text"
                    onClick={() => navigate(crumb.path)}
                  >
                    {crumbText}
                  </button>
                )}
                {!isCurrent ? <span className="text-terminal-muted/60">&gt;</span> : null}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
