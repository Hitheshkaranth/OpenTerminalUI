import { useState, useEffect, useMemo, useRef, useContext } from "react";
import { MoreHorizontal, Plus, Table, Grid3X3, Trash2, Upload, PanelRightOpen } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  fetchWatchlists, createWatchlist, deleteWatchlist,
  addWatchlistSymbols, removeWatchlistSymbol, searchSymbols
} from "../../api/client";
import { AuthContextRef } from "../../contexts/AuthContext";
import { useWatchlistView } from "../../store/watchlistViewStore";
import { REVIEW_STATUSES, useInstrumentReviewStatuses, readInstrumentReviewStatus, type InstrumentReviewStatus } from "../../store/instrumentNotesStore";
import { WatchlistViewSettings } from "./WatchlistViewSettings";
import { WatchlistReviewPane } from "./WatchlistReviewPane";
import { reviewInstrument } from "./reviewInstrument";
import "./WatchlistReview.css";
import { HeatmapView } from "./HeatmapView";
import { fetchQuotesBatch } from "../../api/marketData";
import { useQuotesStream, useQuotesStore } from "../../realtime/useQuotesStream";
import { useSettingsStore } from "../../store/settingsStore";
import { ExportButton } from "../common/ExportButton";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalInput } from "../terminal/TerminalInput";
import { TerminalCombobox } from "../terminal/TerminalCombobox";
import { SymbolContextMenu } from "../common/SymbolContextMenu";
import { WatchlistImportPanel } from "./WatchlistImportPanel";
import { useT } from "../../i18n";
import { extractApiErrorMessage } from "../../api/base";

const PULL_THRESHOLD = 30;
const RELEASE_THRESHOLD = 70;
const SORT_OPTIONS = [
  { id: "manual", label: "Watchlist order" },
  { id: "symbol", label: "Symbol A–Z" },
  { id: "change", label: "Change: highest first" },
  { id: "price", label: "Price: highest first" },
] as const;
type WatchlistSort = typeof SORT_OPTIONS[number]["id"];
const sortKey = (accountId: string) => `ot:watchlist:sort:${encodeURIComponent(accountId)}`;
function readSort(accountId?: string): WatchlistSort {
  if (!accountId) return "manual";
  try {
    const saved = localStorage.getItem(sortKey(accountId));
    return SORT_OPTIONS.some((option) => option.id === saved) ? saved as WatchlistSort : "manual";
  } catch { return "manual"; }
}

export function WatchlistManager() {
  const t = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const accountId = useContext(AuthContextRef)?.user?.id;
  const { view, updateView, storageError } = useWatchlistView(accountId);
  const selectedMarket = useSettingsStore(s => s.selectedMarket);
  const { subscribe, unsubscribe, connectionState } = useQuotesStream(selectedMarket);
  const ticksByToken = useQuotesStore(s => s.ticksByToken);

  const [activeWlId, setActiveWlId] = useState<string | null>(null);
  const [wlNotice, setWlNotice] = useState<string | null>(null);
  const [viewMode, setViewByMode] = useState<"table" | "heatmap" | "review">(() => searchParams.get("view") === "review" ? "review" : searchParams.get("view") === "heatmap" ? "heatmap" : "table");
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(searchParams.get("symbol")?.toUpperCase() || null);
  const [listFilter, setListFilter] = useState("");
  const [reviewFilter, setReviewFilter] = useState<InstrumentReviewStatus | "all">("all");
  useEffect(() => {
    const next = searchParams.get("view");
    setViewByMode(next === "review" ? "review" : next === "heatmap" ? "heatmap" : "table");
    setSelectedSymbol(searchParams.get("symbol")?.toUpperCase() || null);
  }, [searchParams]);
  const selectView = (mode: "table" | "heatmap" | "review") => {
    const next = new URLSearchParams(searchParams); next.set("view", mode); setViewByMode(mode); setSearchParams(next, { replace: true });
  };
  const selectSymbol = (symbol: string) => {
    setSelectedSymbol(symbol);
    if (viewMode === "review") { const next = new URLSearchParams(searchParams); next.set("symbol", symbol); setSearchParams(next, { replace: true }); }
  };
  const selectWatchlist = (id: string) => {
    setActiveWlId(id); setSelectedSymbol(null); setListFilter(""); setReviewFilter("all");
    const next = new URLSearchParams(searchParams); next.delete("name"); next.delete("symbol"); setSearchParams(next, { replace: true });
  };
  const [isCreating, setIsCreating] = useState(false);
  const [newWlName, setNewWlName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isTickerSearchOpen, setIsTickerSearchOpen] = useState(false);
  const [tickerResults, setTickerResults] = useState<any[]>([]);
  const [resultsQuery, setResultsQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ symbol: string; x: number; y: number } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importPending, setImportPending] = useState(false);
  const [sortState, setSortState] = useState<{ accountId?: string; value: WatchlistSort }>(() => ({ accountId, value: readSort(accountId) }));
  const sort = sortState.accountId === accountId ? sortState.value : readSort(accountId);
  const [sortError, setSortError] = useState<string | null>(null);
  const setSort = (value: WatchlistSort) => {
    setSortState({ accountId, value });
    try { if (accountId) localStorage.setItem(sortKey(accountId), value); setSortError(null); }
    catch { setSortError(t("Sort order could not be saved. It will last for this visit.")); }
  };
  const [focusedSymbol, setFocusedSymbol] = useState<string | null>(null);

  useEffect(() => { if (importPending) setContextMenu(null); }, [importPending]);

  // Pull-to-refresh state
  const [pullY, setPullY] = useState(0);
  const pullStartY = useRef(0);
  const isPulling = useRef(false);
  const pullYRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Data fetching
  const { data: watchlists, isLoading: loadingWl, isError: watchlistsError, refetch: retryWatchlists } = useQuery({
    queryKey: ["watchlists", accountId],
    queryFn: ({ signal }) => fetchWatchlists({ signal })
  });

  const activeWl = useMemo(() => {
    const nameParam = searchParams.get("name");
    const safeWatchlists = Array.isArray(watchlists) ? watchlists : [];
    if (nameParam && safeWatchlists.length > 0) {
      const found = safeWatchlists.find(w => w.name.toLowerCase() === nameParam.toLowerCase());
      if (found) return found;
    }
    return safeWatchlists.find(w => w.id === activeWlId) || safeWatchlists[0];
  }, [watchlists, activeWlId, searchParams]);


  // WebSocket Sync
  useEffect(() => {
    if (!activeWl?.symbols.length) return;
    subscribe(activeWl.symbols);
    return () => unsubscribe(activeWl.symbols);
  }, [activeWl?.symbols, subscribe, unsubscribe]);

  // REST fallback: when no live tick has arrived (markets closed / feed idle),
  // show the last/snapshot price so the watchlist is never blank.
  const restQuotesQuery = useQuery({
    queryKey: ["watchlist-quotes", selectedMarket, activeWl?.symbols.join(",") || ""],
    queryFn: async () => {
      const symbols = activeWl?.symbols || [];
      const primary = await fetchQuotesBatch(symbols, selectedMarket).catch(() => ({ quotes: [], status: "unavailable" }));
      const quotes = (primary.quotes || []).map((q) => ({ ...q, market: selectedMarket as string }));
      // A watchlist can mix exchanges (AAPL on an NSE desk): resolve symbols the desk market
      // didn't price against the other country's market instead of leaving them blank.
      const priced = new Set(quotes.filter(q => typeof q.last === "number" && Number.isFinite(q.last) && q.last > 0).map((q) => String(q.symbol).toUpperCase()));
      const missing = symbols.filter((sym) => !priced.has(sym.toUpperCase()));
      if (missing.length) {
        const altMarket = selectedMarket === "NSE" || selectedMarket === "BSE" ? "NASDAQ" : "NSE";
        const alt = await fetchQuotesBatch(missing, altMarket).catch(() => ({ quotes: [] as typeof primary.quotes }));
        quotes.push(...(alt.quotes || []).map((q) => ({ ...q, market: altMarket })));
      }
      return { quotes, partial: primary.status === "unavailable" || quotes.length < symbols.length };
    },
    enabled: Boolean(activeWl?.symbols.length),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const restBySymbol = useMemo(() => {
    const map: Record<string, { ltp: number; change_pct: number; market: string; ts?: string; change_available?: boolean; currency?: string; timestamp_source?: string; volume?: number | null }> = {};
    for (const q of restQuotesQuery.data?.quotes || []) {
      map[String(q.symbol).toUpperCase()] = { ltp: q.last, change_pct: q.changePct, market: q.market, ts: q.ts, change_available: q.change_available, currency: q.currency, timestamp_source: q.timestamp_source, volume: q.volume ?? null };
    }
    return map;
  }, [restQuotesQuery.data]);
  // Markets the rows are actually priced from (e.g. "NASDAQ" for a US list on an NSE desk).
  const quoteMarketsLabel = useMemo(() => {
    const markets = Array.from(new Set(Object.values(restBySymbol).map((q) => q.market)));
    return markets.length ? markets.join("/") : selectedMarket;
  }, [restBySymbol, selectedMarket]);
  // Merge a live tick with the REST fallback so callers get a single quote view.
  const quoteFor = (symbol: string) => {
    const tick = ticksByToken[`${selectedMarket}:${symbol}`];
    const rest = restBySymbol[symbol.toUpperCase()];
    const live = tick && tick.market === selectedMarket && Number.isFinite(tick.ltp) && tick.ltp > 0 && Number.isFinite(Date.parse(tick.ts || "")) && (!rest?.market || rest.market === selectedMarket) && (!rest?.ts || (Number.isFinite(Date.parse(rest.ts)) && Date.parse(tick.ts) >= Date.parse(rest.ts))) ? tick : undefined;
    const price = live?.ltp ?? rest?.ltp;
    const change = viewMode === "review" ? (rest?.change_available === false ? undefined : rest?.change_pct) : live?.change_pct ?? (rest?.change_available === false ? undefined : rest?.change_pct);
    const volume = live?.volume ?? rest?.volume;
    return {
      ltp: typeof price === "number" && Number.isFinite(price) && price > 0 ? price : undefined,
      change_pct: typeof change === "number" && Number.isFinite(change) ? change : undefined,
      volume: typeof volume === "number" && Number.isFinite(volume) && volume >= 0 ? volume : null,
      currency: rest?.currency, timestamp_source: live ? "stream" : rest?.timestamp_source,
      ts: live?.ts || rest?.ts, market: rest?.market || selectedMarket,
      source: live ? t("Last received stream tick") : rest ? t("Quote snapshot") : undefined,
    };
  };

  const reviewStatuses = useInstrumentReviewStatuses(accountId, activeWl?.symbols || []);
  const reviewStorageError = accountId && (activeWl?.symbols || []).some(symbol => Boolean(readInstrumentReviewStatus(accountId, symbol).error));
  const displayedSymbols = (activeWl?.symbols || []).filter((symbol) => symbol.toUpperCase().includes(listFilter.trim().toUpperCase()) && (viewMode !== "review" || reviewFilter === "all" || (reviewStatuses[symbol] || "unreviewed") === reviewFilter));
  if (sort === "symbol") displayedSymbols.sort((left, right) => left.localeCompare(right));
  if (sort === "change" || sort === "price") {
    displayedSymbols.sort((left, right) => {
      const leftQuote = quoteFor(left);
      const rightQuote = quoteFor(right);
      const leftValue = sort === "price" ? leftQuote.ltp : leftQuote.change_pct;
      const rightValue = sort === "price" ? rightQuote.ltp : rightQuote.change_pct;
      const leftValid = typeof leftValue === "number" && Number.isFinite(leftValue);
      const rightValid = typeof rightValue === "number" && Number.isFinite(rightValue);
      if (!leftValid) return rightValid ? 1 : 0;
      if (!rightValid) return -1;
      return rightValue - leftValue;
    });
  }
  const reviewSymbol = displayedSymbols.includes(selectedSymbol || "") ? selectedSymbol! : displayedSymbols[0];
  const reviewIndex = displayedSymbols.indexOf(reviewSymbol);
  const rowTabStop = displayedSymbols.includes(focusedSymbol || "") ? focusedSymbol : displayedSymbols[0];

  // Mutations
  const createMut = useMutation({
    mutationFn: createWatchlist,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["watchlists"] });
      setActiveWlId(data.id);
      setIsCreating(false);
      setNewWlName("");
      setWlNotice(null);
    },
    onError: (error) => setWlNotice(extractApiErrorMessage(error, t("The watchlist could not be created."))),
  });
  const submitNewWatchlist = () => {
    if (importPending) return;
    const name = newWlName.trim();
    if (!name) {
      setWlNotice(t("Enter a name for the watchlist."));
      return;
    }
    setWlNotice(null);
    createMut.mutate(name);
  };

  const deleteMut = useMutation({
    mutationFn: deleteWatchlist,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["watchlists"] }),
    onError: (error) => setWlNotice(extractApiErrorMessage(error, t("The watchlist could not be deleted."))),
  });

  const addSymbolMut = useMutation({
    mutationFn: ({ id, symbols }: { id: string, symbols: string[] }) => addWatchlistSymbols(id, symbols),
    onSuccess: () => {
      setWlNotice(null);
      return queryClient.invalidateQueries({ queryKey: ["watchlists"] });
    },
    onError: (error) => setWlNotice(extractApiErrorMessage(error, t("The symbol could not be added."))),
  });

  const removeSymbolMut = useMutation({
    mutationFn: ({ id, symbol }: { id: string, symbol: string }) => removeWatchlistSymbol(id, symbol),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["watchlists"] })
  });

  const closeContextMenu = () => setContextMenu(null);

  // Add the typed ticker: an exact search match wins, else the top result. Only symbols
  // the search endpoint returned are added, so typos never land in the watchlist.
  // Enter pressed while the (slow) search is still running is remembered and resolved
  // when its results arrive, so the user always gets an add or a "not found" message.
  const pendingAdd = useRef<string | null>(null);
  const resolveAdd = async (typed: string, results: typeof tickerResults) => {
    if (!activeWl) return;
    const listId = activeWl.id;
    const pick = results.find((r) => String(r.ticker).toUpperCase() === typed) ?? results[0];
    const notFound = () => setWlNotice(t("No symbol found for {symbol}.", { symbol: typed }));
    if (!pick) {
      notFound();
      return;
    }
    // The search echoes any typed ticker back with no metadata; only add it if it has a quote.
    const unverified = !pick.name || String(pick.name).toUpperCase() === String(pick.ticker).toUpperCase();
    if (unverified) {
      const check = await fetchQuotesBatch([pick.ticker], selectedMarket).catch(() => null);
      if (!check?.quotes?.length) {
        notFound();
        return;
      }
    }
    setWlNotice(null);
    addSymbolMut.mutate({ id: listId, symbols: [pick.ticker] });
    setSearchQuery("");
    setIsTickerSearchOpen(false);
  };
  const addFromSearch = () => {
    if (!activeWl || importPending) return;
    const typed = searchQuery.trim().toUpperCase();
    if (!typed) return;
    // Results still belong to an earlier query while the debounced search is in flight.
    if (resultsQuery.trim().toUpperCase() !== typed || isSearching) {
      pendingAdd.current = typed;
      setWlNotice(null);
      return;
    }
    void resolveAdd(typed, tickerResults);
  };

  // Search logic
  useEffect(() => {
    if (!searchQuery) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const results = await searchSymbols(searchQuery, selectedMarket === "NASDAQ" ? "NASDAQ" : "NSE");
        // Drop responses for a query the user has already typed past.
        if (!cancelled) {
          const top = results.slice(0, 10);
          setTickerResults(top);
          setResultsQuery(searchQuery);
          if (pendingAdd.current && pendingAdd.current === searchQuery.trim().toUpperCase()) {
            pendingAdd.current = null;
            void resolveAdd(searchQuery.trim().toUpperCase(), top);
          }
        }
      } catch {
        if (!cancelled) {
          setTickerResults([]);
          setResultsQuery(searchQuery);
          if (pendingAdd.current) {
            pendingAdd.current = null;
            setWlNotice(t("Symbol search failed. Try again."));
          }
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, selectedMarket]);

  // Attach native touch listeners so custom Events dispatched via dispatchEvent() are handled
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onStart = (e: Event) => {
      const te = e as any;
      pullStartY.current = te.touches?.[0]?.clientY ?? 0;
      isPulling.current = true;
    };

    const onMove = (e: Event) => {
      if (!isPulling.current) return;
      const te = e as any;
      const delta = (te.touches?.[0]?.clientY ?? 0) - pullStartY.current;
      if (delta > 0) {
        pullYRef.current = delta;
        setPullY(delta);
      }
    };

    const onEnd = () => {
      if (pullYRef.current >= RELEASE_THRESHOLD) {
        queryClient.invalidateQueries({ queryKey: ["watchlists"] });
      }
      pullYRef.current = 0;
      setPullY(0);
      isPulling.current = false;
    };

    el.addEventListener("touchstart", onStart);
    el.addEventListener("touchmove", onMove);
    el.addEventListener("touchend", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
    };
  }, [queryClient]); // eslint-disable-line react-hooks/exhaustive-deps

  const heatmapData = displayedSymbols.map(s => {
    const live = quoteFor(s);
    return {
      ticker: s,
      changePct: live?.change_pct ?? null,
      value: 100, // Default to equal weight for now, can be extended to fetch market cap
      price: live?.ltp ?? null,
      market: live.market,
    };
  });

  return (
    <div className="flex h-full flex-col overflow-hidden bg-terminal-bg lg:flex-row">
      {/* Sidebar: Watchlist List */}
      <aside className="w-full border-r border-terminal-border bg-terminal-panel lg:w-64 flex flex-col shrink-0">
        <div className="flex items-center justify-between border-b border-terminal-border p-3">
          <h2 className="text-xs font-bold uppercase tracking-widest text-terminal-muted">{t("Watchlists")}</h2>
          <button disabled={importPending} aria-label={t("Create watchlist")} onClick={() => setIsCreating(true)} className="text-terminal-muted hover:text-terminal-accent disabled:opacity-50">
            <Plus size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-2 space-y-1">
          {isCreating && (
            <div className="p-2 border border-terminal-accent bg-terminal-accent/5 rounded mb-2">
              <TerminalInput
                autoFocus
                disabled={importPending}
                size="sm"
                placeholder={t("Name...")}
                value={newWlName}
                onChange={e => setNewWlName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') submitNewWatchlist(); }}
              />
              <div className="mt-2 flex gap-2">
                <TerminalButton size="sm" variant="accent" disabled={importPending || createMut.isPending} onClick={submitNewWatchlist}>{t("SAVE")}</TerminalButton>
                <TerminalButton size="sm" onClick={() => { setIsCreating(false); setWlNotice(null); }}>{t("CANCEL")}</TerminalButton>
              </div>
              {wlNotice && <p role="alert" className="mt-2 text-[11px] text-terminal-neg" data-testid="watchlist-create-error">{wlNotice}</p>}
            </div>
          )}

          {watchlists?.map(wl => (
            <div
              key={wl.id}
              className={`group flex items-center justify-between rounded transition-colors ${activeWl?.id === wl.id ? 'bg-terminal-accent/20 text-terminal-accent' : 'text-terminal-muted hover:bg-terminal-bg hover:text-terminal-text'}`}
            >
              <button
                type="button"
                disabled={importPending}
                onClick={() => selectWatchlist(wl.id)}
                className="flex min-w-0 flex-1 flex-col px-3 py-2 text-left"
                aria-pressed={activeWl?.id === wl.id}
              >
                <span className="text-xs font-bold uppercase">{wl.name}</span>
                <span className="text-[9px] opacity-60">{t("{count} items", { count: wl.symbols.length })}</span>
              </button>
              <button
                disabled={importPending}
                onClick={(e) => { e.stopPropagation(); if (confirm(t("Delete watchlist {name}?", { name: wl.name }))) deleteMut.mutate(wl.id); }}
                className="mr-2 text-terminal-neg opacity-0 hover:text-red-400 group-hover:opacity-100 focus:opacity-100"
                aria-label={t("Delete watchlist {name}", { name: wl.name })}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Header — always rendered so "Add to Watchlist" is always visible */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-terminal-border bg-terminal-panel/50 px-4 py-2">
          <div className="flex flex-wrap items-center gap-3">
            {activeWl && (
              <>
                <h1 className="text-sm font-bold uppercase text-terminal-accent">{activeWl.name}</h1>
                <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-0.5 text-[10px] uppercase text-terminal-muted" data-testid="watchlist-route-status">
                  {quoteMarketsLabel} {t(connectionState)}
                </div>
                <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-0.5 text-[10px] uppercase text-terminal-muted">
                  {t("{count} symbols", { count: activeWl.symbols.length })}
                </div>
                <div className="flex rounded border border-terminal-border p-0.5 bg-terminal-bg">
                  <button type="button" aria-label={t("Show watchlist review desk")} aria-pressed={viewMode === "review"} onClick={() => selectView("review")} className={`p-1 rounded-sm ${viewMode === 'review' ? 'bg-terminal-accent text-terminal-bg' : 'text-terminal-muted'}`}><PanelRightOpen size={14} /></button>
                  <button
                    type="button"
                    aria-label={t("Show watchlist table")}
                    aria-pressed={viewMode === "table"}
                    onClick={() => selectView("table")}
                    className={`p-1 rounded-sm ${viewMode === 'table' ? 'bg-terminal-accent text-terminal-bg' : 'text-terminal-muted'}`}
                  >
                    <Table size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={t("Show watchlist heatmap")}
                    aria-pressed={viewMode === "heatmap"}
                    onClick={() => selectView("heatmap")}
                    className={`p-1 rounded-sm ${viewMode === 'heatmap' ? 'bg-terminal-accent text-terminal-bg' : 'text-terminal-muted'}`}
                  >
                    <Grid3X3 size={14} />
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeWl && (
              <>
                <ExportButton
                  source="watchlist"
                  data={activeWl.symbols.map(s => {
                    const live = quoteFor(s);
                    return { symbol: s, price: live?.ltp, change_pct: live?.change_pct, volume: live?.volume };
                  })}
                  filename={`${activeWl.name}_watchlist.csv`}
                />
                <TerminalButton size="sm" disabled={importPending} aria-expanded={importOpen} aria-controls="watchlist-import-region" leftIcon={<Upload size={13} aria-hidden="true" />} onClick={() => setImportOpen((open) => !open)}>{t("Import symbols")}</TerminalButton>
                <fieldset disabled={importPending} className="relative min-w-0 w-52">
                  <TerminalCombobox
                  placeholder={t("Search ticker...")}
                  listClassName="absolute right-0 z-50 mt-1 max-h-64 w-72 overflow-auto rounded-sm border border-terminal-border bg-terminal-panel p-1 shadow-lg"
                  itemClassName="cursor-pointer rounded-sm hover:bg-terminal-accent/15"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addFromSearch();
                    }
                  }}
                  value={searchQuery}
                  items={tickerResults}
                  loading={isSearching}
                  open={isTickerSearchOpen}
                  onFocus={() => setIsTickerSearchOpen(true)}
                  onBlur={() => setTimeout(() => setIsTickerSearchOpen(false), 200)}
                  onChange={v => setSearchQuery(v)}
                  getItemKey={item => item.ticker}
                  onSelect={item => {
                    if (importPending) return;
                    addSymbolMut.mutate({ id: activeWl.id, symbols: [item.ticker] });
                    setSearchQuery("");
                    setIsTickerSearchOpen(false);
                  }}
                  renderItem={(item) => (
                    <div className="flex items-center justify-between text-xs px-2 py-1">
                      <span className="font-bold">{item.ticker}</span>
                      <span className="text-terminal-muted truncate ml-2">{item.name}</span>
                    </div>
                  )}
                />
              </fieldset>
              </>
            )}
            <TerminalButton
              size="sm"
              disabled={importPending}
              variant="accent"
              onClick={() => {
                if (!activeWl) setIsCreating(true);
                else if (searchQuery.trim()) addFromSearch();
                else setIsTickerSearchOpen(true);
              }}
            >
              {t("Add to Watchlist")}
            </TerminalButton>
          </div>
        </header>

        {wlNotice && !isCreating && (
          <div role="alert" className="flex items-center justify-between gap-2 border-b border-terminal-border bg-terminal-neg/10 px-4 py-1.5 text-xs text-terminal-neg" data-testid="watchlist-notice">
            <span>{wlNotice}</span>
            <button type="button" className="text-terminal-muted hover:text-terminal-text" onClick={() => setWlNotice(null)} aria-label={t("Dismiss")}>×</button>
          </div>
        )}

        {/* Scrollable body — div.space-y-3.p-4 always present for touch-event targeting */}
        <div className="flex-1 overflow-auto">
          {pullY > PULL_THRESHOLD && (
            <div className="border-b border-terminal-border py-2 text-center text-xs text-terminal-muted">
              {pullY >= RELEASE_THRESHOLD ? t("Release to refresh") : t("Pull to refresh")}
            </div>
          )}
          <div
            ref={containerRef}
            className="space-y-3 p-4"
          >
            {activeWl && importOpen && <div id="watchlist-import-region"><WatchlistImportPanel key={activeWl.id} watchlist={activeWl} onPendingChange={setImportPending} onClose={() => setImportOpen(false)} onImported={() => { void queryClient.invalidateQueries({ queryKey: ["watchlists"] }); }} /></div>}
            {activeWl && viewMode !== "heatmap" && <div className="flex flex-wrap items-center justify-between gap-3">
              <p id="watchlist-keyboard-help" className="text-[11px] text-terminal-muted">{viewMode === "review" ? t("Select a row or use ↑ / ↓ to update the preview. Enter opens its full workspace. Notes stay with their symbol.") : t("Focus a row, use ↑ / ↓ or Home / End to move, and Enter to open its workspace.")}</p>
              <label className="flex items-center gap-2 text-xs text-terminal-muted">{t("Sort rows")}<select value={sort} onChange={(event) => setSort(event.target.value as WatchlistSort)} className="min-h-8 rounded-sm border border-terminal-border bg-terminal-panel px-2 text-xs text-terminal-text focus-visible:outline focus-visible:outline-terminal-accent">{SORT_OPTIONS.map((option) => <option key={option.id} value={option.id}>{t(option.label)}</option>)}</select></label>
            </div>}
            {viewMode === "review" && searchParams.get("symbol") && activeWl && !activeWl.symbols.includes(searchParams.get("symbol")!.toUpperCase()) && <p role="status" className="text-xs text-terminal-warn">{t("{symbol} is not in {name}. The preview shows an available list member. Choose another list or add the requested symbol.", { symbol: searchParams.get("symbol") || "", name: activeWl.name })}</p>}
            {reviewStorageError && viewMode === "review" && <p role="status" className="text-xs text-terminal-warn">{t("Some saved review statuses could not be read. Status filters may be incomplete; open the notes panel to retry a status.")}</p>}
            {activeWl && <div className="watchlist-review-filter"><label>{t("Filter watchlist")}<input value={listFilter} onChange={event => setListFilter(event.target.value)} placeholder={t("Find a symbol")} maxLength={80} /></label>{viewMode === "review" && <label>{t("Review status")}<select aria-label={t("Filter by review status")} value={reviewFilter} onChange={event => setReviewFilter(event.target.value as InstrumentReviewStatus | "all")}><option value="all">{t("All statuses")}</option>{REVIEW_STATUSES.map(item => <option key={item.value} value={item.value}>{t(item.label)}</option>)}</select></label>}<p role="status">{t("{shown} of {total} symbols", { shown: displayedSymbols.length, total: activeWl.symbols.length })}</p>{viewMode === "review" && reviewSymbol && <button type="button" className="underline" onClick={() => { const panel = document.getElementById("watchlist-selected-preview"); panel?.scrollIntoView({ block: "start" }); panel?.focus({ preventScroll: true }); }}>{t("Jump to preview")}</button>}{(listFilter || reviewFilter !== "all") && <button type="button" onClick={() => { setListFilter(""); setReviewFilter("all"); }}>{t("Clear filters")}</button>}</div>}
            {activeWl && viewMode !== "heatmap" && <WatchlistViewSettings view={view} onChange={updateView} storageError={storageError || sortError} />}
            {watchlistsError ? <div role="alert" className="p-4 text-sm text-terminal-muted">{t("Watchlists could not be loaded.")} <button type="button" className="underline" onClick={() => void retryWatchlists()}>{t("Retry watchlists")}</button></div> : loadingWl ? (
              <p className="animate-pulse text-center text-xs text-terminal-muted">{t("SYNCHRONIZING WATCHLISTS...")}</p>
            ) : activeWl ? (
              viewMode !== "heatmap" ? (
                <div className={`watchlist-review-layout ${viewMode === "review" && reviewSymbol ? "has-preview" : ""}`}>
                <div className="watchlist-review-list"><div className="overflow-x-auto rounded border border-terminal-border">
                  <table className={`watchlist-review-table w-full text-left text-xs font-mono ${view.density === "comfortable" ? "is-comfortable" : ""}`} aria-describedby="watchlist-keyboard-help">
                    <caption className="sr-only">{t("{name} watchlist quotes", { name: activeWl.name })}</caption>
                    <thead className="bg-terminal-panel text-terminal-muted border-b border-terminal-border">
                      <tr>
                        <th scope="col" aria-sort={sort === "symbol" ? "ascending" : undefined} className="px-3 py-2">{t("SYMBOL")}</th>
                        {view.columns.last && <th scope="col" aria-sort={sort === "price" ? "descending" : undefined} className="px-3 py-2 text-right">{t("LTP")}</th>}
                        {view.columns.change && <th scope="col" aria-sort={sort === "change" ? "descending" : undefined} className="px-3 py-2 text-right">{t("CHG%")}</th>}
                        {view.columns.volume && <th scope="col" className="px-3 py-2 text-right">{t("VOLUME")}</th>}{viewMode === "review" && <th scope="col" className="px-3 py-2">{t("REVIEW")}</th>}
                        <th scope="col" className="px-3 py-2 text-center">{t("ACTION")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-terminal-border/30">
                      {displayedSymbols.map(s => {
                        const live = quoteFor(s);
                        const changePct = Number.isFinite(Number(live?.change_pct)) && live?.ltp != null ? Number(live.change_pct) : null;
                        return (
                          <tr
                            key={s}
                            className="cursor-pointer hover:bg-terminal-accent/5 focus-within:bg-terminal-accent/5 focus-visible:outline focus-visible:outline-1 focus-visible:outline-terminal-accent"
                            tabIndex={rowTabStop === s ? 0 : -1}
                            data-watchlist-symbol={s}
                            aria-selected={viewMode === "review" ? s === reviewSymbol : undefined}
                            onFocus={(event) => { if (event.target === event.currentTarget) { setFocusedSymbol(s); if (viewMode === "review") selectSymbol(s); } }}
                            onClick={() => viewMode === "review" ? selectSymbol(s) : navigate(reviewInstrument(s, quoteFor(s).market).primaryPath)}
                            onKeyDown={(event) => {
                              if (event.target !== event.currentTarget) return;
                              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                                event.preventDefault();
                                event.stopPropagation();
                                const rows = Array.from(event.currentTarget.closest("table")!.querySelectorAll<HTMLTableRowElement>("tbody tr[data-watchlist-symbol]"));
                                const index = rows.indexOf(event.currentTarget);
                                const target = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
                                rows[target]?.focus();
                              }
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                navigate(reviewInstrument(s, quoteFor(s).market).primaryPath);
                              }
                              if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                                event.preventDefault();
                                const rect = event.currentTarget.getBoundingClientRect();
                                setContextMenu({ symbol: s, x: rect.left + Math.min(rect.width / 2, 220), y: rect.bottom + 4 });
                              }
                            }}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setContextMenu({ symbol: s, x: event.clientX, y: event.clientY });
                            }}
                          >
                            <td className="px-3 py-2 font-bold text-terminal-accent">{s}</td>
                            {view.columns.last && <td className="px-3 py-2 text-right text-terminal-text">{live?.ltp?.toFixed(2) || '--'}</td>}
                            {view.columns.change && <td className={`px-3 py-2 text-right ${changePct == null || changePct === 0 ? 'text-terminal-muted' : changePct > 0 ? 'text-terminal-pos' : 'text-terminal-neg'}`}>
                              {changePct == null ? '--' : `${changePct > 0 ? '+' : ''}${changePct.toFixed(2)}%`}
                            </td>}
                            {view.columns.volume && <td className="px-3 py-2 text-right text-terminal-muted">{live?.volume == null ? '--' : live.volume.toLocaleString()}</td>}{viewMode === "review" && <td className="px-3 py-2 text-terminal-muted">{t(REVIEW_STATUSES.find(item => item.value === (reviewStatuses[s] || "unreviewed"))?.label || "")}</td>}
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                disabled={importPending}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setContextMenu({ symbol: s, x: rect.left, y: rect.bottom + 4 });
                                }}
                                className="mr-2 text-terminal-muted hover:text-terminal-accent"
                                aria-label={t("Open context menu for {symbol}", { symbol: s })}
                              >
                                <MoreHorizontal size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={importPending}
                                onClick={(e) => { e.stopPropagation(); removeSymbolMut.mutate({ id: activeWl.id, symbol: s }); }}
                                className="text-terminal-muted hover:text-terminal-neg"
                                aria-label={t("Remove {symbol} from watchlist", { symbol: s })}
                              >
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>{displayedSymbols.length === 0 && <p role="status" className="p-4 text-sm text-terminal-muted">{activeWl.symbols.length ? t("No symbols match these filters. Clear filters to continue reviewing.") : t("Add or import symbols to start reviewing this watchlist.")}</p>}<p className="mt-2 text-[11px] text-terminal-muted">{t("Exports include all quote columns, regardless of visible columns.")}</p></div>
                {viewMode === "review" && reviewSymbol && <WatchlistReviewPane symbol={reviewSymbol} market={selectedMarket} quote={quoteFor(reviewSymbol)} index={reviewIndex} count={displayedSymbols.length} loading={restQuotesQuery.isFetching} error={restQuotesQuery.isError || Boolean(restQuotesQuery.data?.partial)} onPrevious={() => selectSymbol(displayedSymbols[reviewIndex - 1])} onNext={() => selectSymbol(displayedSymbols[reviewIndex + 1])} />}
                </div>
              ) : (
                <div className="h-full rounded border border-terminal-border bg-terminal-panel/30 p-2">
                  <HeatmapView
                    data={heatmapData}
                    width={800}
                    height={500}
                    sizeBy="equal"
                  />
                </div>
              )
            ) : (
              <p className="text-center text-sm italic text-terminal-muted">
                {t("Select or create a watchlist to begin.")}
              </p>
            )}
          </div>
        </div>
      </main>

      {contextMenu && activeWl ? (
        <SymbolContextMenu
          open={Boolean(contextMenu)}
          symbol={contextMenu.symbol}
          anchor={{ x: contextMenu.x, y: contextMenu.y }}
          onClose={closeContextMenu}
          market={selectedMarket}
          customActions={[
            {
              id: "watchlist-remove-symbol",
              label: t("Remove from Watchlist"),
              danger: true,
              onAction: async (symbol) => {
                await removeSymbolMut.mutateAsync({ id: activeWl.id, symbol });
              },
            },
          ]}
        />
      ) : null}
    </div>
  );
}
