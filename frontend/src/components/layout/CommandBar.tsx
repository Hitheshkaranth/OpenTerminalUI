import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, History, Command as CommandIcon, Loader2, Sparkles, X, ArrowRight } from "lucide-react";
import Fuse from "fuse.js";
import { useNavigate } from "react-router-dom";

import {
  aiQuery,
  fetchChart,
  fetchCryptoCandles,
  fetchCryptoCoinDetail,
  fetchCryptoSearch,
  fetchQuotesBatch,
  searchSymbols,
  type SearchSymbolItem,
} from "../../api/client";
import { AiThinking } from "../ai/AiVisuals";
import { SparklineCell } from "../home/SparklineCell";
import { inferRecentSecurityAssetClass, inferRecentSecurityMarket, useRecentSecurities } from "../../hooks/useRecentSecurities";
import {
  COMMAND_FUNCTIONS,
  buildAssetDisambiguationOptions,
  buildTickerCommandHints,
  parseCommand,
  type CommandExecutionResult,
  type CommandSuggestion,
} from "./commanding";
import { useSettingsStore } from "../../store/settingsStore";
import { useStockStore } from "../../store/stockStore";
import { AIQueryResult } from "../../types";
import { useT } from "../../i18n";

/**
 * Symbol search echoes an unknown query back as a ticker whose name is the
 * query itself ("HEATMAP" / "HEATMAP"); only a match with a real name counts.
 */
function isVerifiedSymbolMatch(item: { ticker?: string | null; name?: string | null }, symbol: string): boolean {
  const ticker = String(item.ticker || "").trim().toUpperCase();
  const name = String(item.name || "").trim().toUpperCase();
  return ticker === symbol && Boolean(name) && name !== ticker;
}

type Props = {
  onExecute: (command: string) => Promise<CommandExecutionResult> | CommandExecutionResult;
};

const HISTORY_KEY = "ot:gobar:history:v1";
const INSTRUMENT_CACHE_KEY = "ot:gobar:instrument-cache:v1";
const MAX_HISTORY = 20;

type VisualState = "idle" | "success" | "error";
type PreviewState = {
  symbol: string;
  name: string;
  marketLabel: string;
  assetClassLabel: string;
  price: number | null;
  changePercent: number | null;
  sparkline: number[];
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage failures
  }
}

function dedupeTickers(items: SearchSymbolItem[]): SearchSymbolItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = `${String(item.ticker || "").toUpperCase()}|${String(item.exchange || "").toUpperCase()}|${String(item.name || "").toUpperCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function isCryptoSymbol(symbol: string, exchange?: string) {
  return /-USD$/i.test(symbol) || String(exchange ?? "").trim().toUpperCase().includes("CRYPTO");
}

function looksLikeTickerToken(token?: string) {
  return Boolean(token) && /^[A-Z0-9.\-]{1,20}$/i.test(String(token).trim());
}

function mapSymbolSearchMarket(exchange?: string, countryCode?: string) {
  const normalizedExchange = String(exchange ?? "").trim().toUpperCase();
  const normalizedCountry = String(countryCode ?? "").trim().toUpperCase();
  return normalizedExchange === "NSE" || normalizedExchange === "BSE" || normalizedCountry === "IN" ? "NSE" : "NASDAQ";
}

function formatPreviewPrice(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "--";
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatPreviewChange(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "--";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function formatAssetClassLabel(value: string) {
  return value.toUpperCase();
}

function findSymbolMetadata(
  symbol: string,
  searchUniverse: SearchSymbolItem[],
  recentSecurities: Array<{ symbol: string; name: string; market: "IN" | "US" }>,
) {
  const match = searchUniverse.find((item) => String(item.ticker || "").trim().toUpperCase() === symbol);
  if (match) {
    return {
      name: match.name,
      exchange: match.exchange,
      countryCode: match.country_code,
    };
  }

  const recent = recentSecurities.find((item) => item.symbol === symbol);
  if (recent) {
    return {
      name: recent.name,
      exchange: undefined,
      countryCode: recent.market,
    };
  }

  return {
    name: symbol,
    exchange: undefined,
    countryCode: undefined,
  };
}

export function CommandBar({ onExecute }: Props) {
  const t = useT();
  const navigate = useNavigate();
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const activeTicker = useStockStore((s) => s.ticker);
  const { recentSecurities, addRecent } = useRecentSecurities();

  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);

  // AI States
  const [thinking, setThinking] = useState(false);
  const [aiResult, setAiResult] = useState<AIQueryResult | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiHistory, setAiHistory] = useState<string[]>([]);

  const [flashState, setFlashState] = useState<VisualState>("idle");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [history, setHistory] = useState<string[]>(() => (typeof window !== "undefined" ? readJson<string[]>(HISTORY_KEY, []) : []));
  const [reverseSearchOpen, setReverseSearchOpen] = useState(false);
  const [remoteTickers, setRemoteTickers] = useState<SearchSymbolItem[]>([]);
  const [searchingTickers, setSearchingTickers] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [instrumentCache, setInstrumentCache] = useState<SearchSymbolItem[]>(() => (typeof window !== "undefined" ? readJson<SearchSymbolItem[]>(INSTRUMENT_CACHE_KEY, []) : []));
  const [isOpen, setIsOpen] = useState(false);
  // Shown under the bar when Enter could not be resolved (unknown symbol/word).
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);
  const searchReqRef = useRef(0);
  const previewReqRef = useRef(0);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedIndexRef = useRef(0);

  const closeCommandPalette = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setReverseSearchOpen(false);
    setPreview(null);
    if (restoreFocus) {
      window.setTimeout(() => lastFocusedElementRef.current?.focus(), 0);
    }
  }, []);

  useEffect(() => {
    writeJson(HISTORY_KEY, history.slice(0, MAX_HISTORY));
  }, [history]);

  useEffect(() => {
    writeJson(INSTRUMENT_CACHE_KEY, instrumentCache.slice(0, 200));
  }, [instrumentCache]);

  useEffect(() => {
    const focusCommandBar = () => {
      lastFocusedElementRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      inputRef.current?.focus();
      inputRef.current?.select();
      setIsOpen(true);
      setReverseSearchOpen(false);
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isEditing = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable),
      );

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "g") {
        ev.preventDefault();
        focusCommandBar();
        return;
      }

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "r" && document.activeElement === inputRef.current) {
        ev.preventDefault();
        setReverseSearchOpen((v) => !v);
        setIsOpen(true);
        return;
      }

      if (ev.key === "Escape" && (document.activeElement === inputRef.current || isEditing)) {
        closeCommandPalette(true);
        inputRef.current?.blur();
      }
    };

    // A rebound "Focus GO Bar" shortcut arrives as an app action.
    const onAction = (ev: Event) => {
      if ((ev as CustomEvent).detail === "focus-go-bar") focusCommandBar();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("focus-command-bar", focusCommandBar as EventListener);
    window.addEventListener("otui-action", onAction);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("focus-command-bar", focusCommandBar as EventListener);
      window.removeEventListener("otui-action", onAction);
    };
  }, [closeCommandPalette]);

  useEffect(() => {
    const query = value.trim();
    if (query.length < 2) {
      setRemoteTickers([]);
      setSearchingTickers(false);
      return;
    }

    const reqId = ++searchReqRef.current;
    setSearchingTickers(true);
    const timer = setTimeout(() => {
      void (async () => {
        // The backend /search already returns cross-market matches (an NSE stock surfaces even when
        // market=NASDAQ), so a single market query suffices. A second per-market request was hanging
        // in the browser and blocking the whole await. allSettled keeps a crypto failure from wiping
        // the equity results.
        const settled = await Promise.allSettled([
          searchSymbols(query, selectedMarket),
          fetchCryptoSearch(query),
        ]);
        if (reqId !== searchReqRef.current) return;
        const collected = settled.flatMap((r) => (r.status === "fulfilled" && Array.isArray(r.value) ? r.value : []));
        const merged = dedupeTickers(collected).slice(0, 20);
        setRemoteTickers(merged);
        if (merged.length) {
          setInstrumentCache((prev) => {
            const next = dedupeTickers([...merged, ...prev]);
            return next.slice(0, 200);
          });
        }
        if (reqId === searchReqRef.current) setSearchingTickers(false);
      })();
    }, 180);

    return () => clearTimeout(timer);
  }, [selectedMarket, value]);

  const searchUniverse = useMemo(() => dedupeTickers([...remoteTickers, ...instrumentCache]).slice(0, 80), [instrumentCache, remoteTickers]);

  const previewTarget = useMemo(() => {
    const query = value.trim();
    if (!query || reverseSearchOpen) return null;

    const parsed = parseCommand(query);
    const bestSearchMatch = remoteTickers[0];
    const symbol =
      bestSearchMatch && !query.includes(" ")
        ? String(bestSearchMatch.ticker || "").trim().toUpperCase()
        : parsed.kind === "ticker" || parsed.kind === "ticker-function"
          ? parsed.ticker
          : parsed.kind === "function" && looksLikeTickerToken(parsed.modifiers[0])
            ? parsed.modifiers[0]
          : "";

    if (!symbol) return null;

    const metadata = findSymbolMetadata(symbol, searchUniverse, recentSecurities);

    return {
      symbol,
      name: metadata.name || symbol,
      exchange: metadata.exchange,
      countryCode: metadata.countryCode,
      market: selectedMarket,
      isCrypto: isCryptoSymbol(symbol, metadata.exchange),
    };
  }, [recentSecurities, remoteTickers, reverseSearchOpen, searchUniverse, selectedMarket, value]);

  useEffect(() => {
    if (!focused || !previewTarget) {
      previewReqRef.current += 1;
      setPreview(null);
      setPreviewLoading(false);
      return;
    }

    const requestId = ++previewReqRef.current;
    setPreviewLoading(false);
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      void (async () => {
        try {
          if (previewTarget.isCrypto) {
            const [detail, candles] = await Promise.all([
              fetchCryptoCoinDetail(previewTarget.symbol),
              fetchCryptoCandles(previewTarget.symbol, "1d", "5d"),
            ]);
            if (requestId !== previewReqRef.current) return;

            setPreview({
              symbol: previewTarget.symbol,
              name: detail.name || previewTarget.name || previewTarget.symbol,
              marketLabel: "CRYPTO",
              assetClassLabel: formatAssetClassLabel("crypto"),
              price: typeof detail.price === "number" ? detail.price : null,
              changePercent: typeof detail.change_24h === "number" ? detail.change_24h : null,
              sparkline:
                candles.data?.map((point) => Number(point.c)).filter((point) => Number.isFinite(point)).slice(-5) ??
                detail.sparkline.slice(-5),
            });
            return;
          }

          const [quotesResponse, chartResponse] = await Promise.all([
            fetchQuotesBatch([previewTarget.symbol], previewTarget.market),
            fetchChart(previewTarget.symbol, "1d", "5d", previewTarget.market),
          ]);
          if (requestId !== previewReqRef.current) return;

          const quote = quotesResponse.quotes[0];
          setPreview({
            symbol: previewTarget.symbol,
            name: previewTarget.name || previewTarget.symbol,
            marketLabel: previewTarget.market,
            assetClassLabel: formatAssetClassLabel(
              inferRecentSecurityAssetClass(previewTarget.symbol, previewTarget.exchange),
            ),
            price: typeof quote?.last === "number" ? quote.last : null,
            changePercent: typeof quote?.changePct === "number" ? quote.changePct : null,
            sparkline: (chartResponse.data || [])
              .map((point) => Number(point.c))
              .filter((point) => Number.isFinite(point))
              .slice(-5),
          });
        } catch {
          if (requestId === previewReqRef.current) {
            setPreview(null);
          }
        } finally {
          if (requestId === previewReqRef.current) {
            setPreviewLoading(false);
          }
        }
      })();
    }, 300);

    return () => clearTimeout(timer);
  }, [focused, previewTarget]);

  const suggestions = useMemo<CommandSuggestion[]>(() => {
    const q = value.trim();
    const items: Array<CommandSuggestion & { score: number }> = [];
    const disambiguationOptions = q ? buildAssetDisambiguationOptions(q, searchUniverse) : [];
    const firstToken = (q.split(/\s+/)[0] || "").toUpperCase();
    // Only offer "<SYM> FA / CH / NEWS" shortcuts for a symbol we actually know;
    // otherwise any word ("WHAT", "HEATMAP") would be turned into a fake ticker.
    const knownSymbol =
      Boolean(firstToken) &&
      (searchUniverse.some((item) => isVerifiedSymbolMatch(item, firstToken)) ||
        recentSecurities.some((item) => item.symbol.toUpperCase() === firstToken));
    const tickerHints = q && knownSymbol ? buildTickerCommandHints(q) : [];
    const isQuestion = Boolean(q) && q.includes(" ") && parseCommand(q).kind === "natural-language";

    if (reverseSearchOpen) {
      if (q) {
        const histFuse = new Fuse(history.map((cmd, idx) => ({ cmd, idx })), {
          keys: ["cmd"],
          includeScore: true,
          threshold: 0.4,
        });
        histFuse.search(q, { limit: 20 }).forEach((result) => {
          items.push({
            kind: "recent",
            key: `recent:${result.item.idx}:${result.item.cmd}`,
            title: result.item.cmd,
            subtitle: "Command history",
            command: result.item.cmd,
            score: 1000 - (result.score ?? 1) * 1000,
          });
        });
      } else {
        history.forEach((cmd, idx) => {
          items.push({
            kind: "recent",
            key: `recent:${idx}:${cmd}`,
            title: cmd,
            subtitle: "Command history",
            command: cmd,
            score: 1000 - idx,
          });
        });
      }
      return items.sort((a, b) => b.score - a.score).slice(0, 20);
    }

    if (!q) {
      recentSecurities.slice(0, 6).forEach((security, idx) => {
        items.push({
          kind: "ticker",
          key: `recent-security:${security.symbol}`,
          title: security.symbol,
          subtitle: [t("Recent security"), security.name, security.market, formatAssetClassLabel(security.assetClass)]
            .filter(Boolean)
            .join(" - "),
          command: security.symbol,
          market: security.market === "IN" ? "NSE" : "NASDAQ",
          price: security.lastPrice ?? null,
          score: 600 - idx,
        });
      });
    }

    if (isQuestion) {
      items.push({
        kind: "hint",
        key: "ask-ai",
        title: t("Ask AI"),
        subtitle: "Send this question to the AI assistant",
        command: q,
        score: 5000,
      });
    }

    if (q) {
      disambiguationOptions.forEach((option, idx) => {
        items.push({
          kind: "disambiguation",
          key: option.key,
          title: option.symbol,
          subtitle: option.description,
          command: option.command,
          score: 1200 - idx,
        });
      });

      tickerHints.forEach((hint, idx) => {
        items.push({
          kind: "hint",
          key: hint.key,
          title: hint.title,
          subtitle: hint.subtitle,
          command: hint.command,
          score: 960 - idx,
        });
      });
    }

    if (q) {
      const historyFuse = new Fuse(history.map((cmd, idx) => ({ cmd, idx })), {
        keys: ["cmd"],
        includeScore: true,
        threshold: 0.45,
      });
      historyFuse.search(q, { limit: 6 }).forEach((result) => {
        items.push({
          kind: "recent",
          key: `history:${result.item.idx}:${result.item.cmd}`,
          title: result.item.cmd,
          subtitle: "Recent command",
          command: result.item.cmd,
          score: 400 - (result.score ?? 1) * 200,
        });
      });
    } else {
      history.slice(0, 4).forEach((cmd, idx) => {
        items.push({
          kind: "recent",
          key: `history:${idx}:${cmd}`,
          title: cmd,
          subtitle: "Recent command",
          command: cmd,
          score: 220 - idx,
        });
      });
    }

    if (q) {
      const fnFuse = new Fuse(
        COMMAND_FUNCTIONS.map((fn) => ({
          ...fn,
          aliasText: (fn.aliases || []).join(" "),
        })),
        {
          keys: [
            { name: "code", weight: 0.45 },
            { name: "label", weight: 0.25 },
            { name: "description", weight: 0.2 },
            { name: "aliasText", weight: 0.1 },
          ],
          includeScore: true,
          threshold: 0.42,
        },
      );
      fnFuse.search(q, { limit: 8 }).forEach((result) => {
        const fn = result.item;
        items.push({
          kind: "function",
          key: `fn:${fn.code}`,
          title: fn.code,
          subtitle: fn.description,
          command: fn.code,
          score: 350 - (result.score ?? 1) * 200,
        });
      });
    } else {
      COMMAND_FUNCTIONS.slice(0, 6).forEach((fn, idx) => {
        items.push({
          kind: "function",
          key: `fn:${fn.code}`,
          title: fn.code,
          subtitle: fn.description,
          command: fn.code,
          score: 180 - idx,
        });
      });
    }

    const recentSymbols = new Set(recentSecurities.map((security) => security.symbol));
    const tickerPool = q ? searchUniverse : searchUniverse.filter((item) => !recentSymbols.has(String(item.ticker || "").toUpperCase()));
    if (q) {
      const tickerFuse = new Fuse(
        tickerPool.map((item) => ({
          ...item,
          ticker: String(item.ticker || "").toUpperCase(),
          exchange: String(item.exchange || "").toUpperCase(),
        })),
        {
          keys: [
            { name: "ticker", weight: 0.55 },
            { name: "name", weight: 0.3 },
            { name: "exchange", weight: 0.15 },
          ],
          includeScore: true,
          threshold: 0.38,
        },
      );
      tickerFuse.search(q, { limit: 8 }).forEach((result) => {
        const item = result.item;
        const symbol = String(item.ticker || "").toUpperCase();
        if (!symbol) return;
        items.push({
          kind: "ticker",
          key: `ticker:${symbol}:${item.exchange || ""}`,
          title: symbol,
          subtitle: [item.name, item.exchange].filter(Boolean).join(" - "),
          command: symbol,
          market: mapSymbolSearchMarket(item.exchange, item.country_code),
          price: null,
          score: 1100 - (result.score ?? 1) * 250,
        });
      });
    } else {
      tickerPool.slice(0, 4).forEach((item, idx) => {
        const symbol = String(item.ticker || "").toUpperCase();
        if (!symbol) return;
        items.push({
          kind: "ticker",
          key: `ticker:${symbol}:${item.exchange || ""}`,
          title: symbol,
          subtitle: [item.name, item.exchange].filter(Boolean).join(" - "),
          command: symbol,
          market: mapSymbolSearchMarket(item.exchange, item.country_code),
          price: null,
          score: 100 - idx,
        });
      });
    }

    return items
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map(({ score: _score, ...rest }) => rest);
  }, [history, recentSecurities, reverseSearchOpen, searchUniverse, t, value]);

  useEffect(() => {
    setSelectedIndex(0);
    selectedIndexRef.current = 0;
    setNotice(null);
  }, [value, reverseSearchOpen]);

  const commitHistory = (cmd: string) => {
    const normalized = cmd.trim();
    if (!normalized) return;
    setHistory((prev) => [normalized, ...prev.filter((v) => v !== normalized)].slice(0, MAX_HISTORY));
  };

  const commitRecentSecurity = (command: string) => {
    const parsed = parseCommand(command);
    if (parsed.kind !== "ticker" && parsed.kind !== "ticker-function") return;

    const symbol = parsed.ticker;
    const metadata = findSymbolMetadata(symbol, searchUniverse, recentSecurities);

    const previewPrice = preview?.symbol === symbol ? preview.price ?? undefined : undefined;
    const previewChange = preview?.symbol === symbol ? preview.changePercent ?? undefined : undefined;

    addRecent(
      symbol,
      metadata.name || preview?.name || symbol,
      inferRecentSecurityAssetClass(symbol, metadata.exchange),
      inferRecentSecurityMarket(
        metadata.countryCode,
        metadata.exchange || selectedMarket,
      ),
      previewPrice,
      previewChange,
    );
  };

  const triggerFlash = (next: VisualState) => {
    setFlashState(next);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlashState("idle"), 420);
  };

  useEffect(() => () => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
  }, []);

  const handleAiQuery = async (query: string) => {
    setThinking(true);
    setAiOpen(true);
    setAiResult(null);
    try {
      const result = await aiQuery(query, {
        active_symbol: activeTicker,
        history: aiHistory.slice(-5)
      });
      setAiResult(result);
      setAiHistory(prev => [...prev, query].slice(-5));

      if (result.type === "chart_command" && result.data?.url) {
        navigate(result.data.url);
      }
    } catch (err) {
      setAiResult({ type: "text_answer", data: { text: t("Error connecting to AI service.") }, explanation: t("Connection error") });
    } finally {
      setThinking(false);
    }
  };

  const isKnownSymbol = async (symbol: string): Promise<boolean> => {
    const upper = symbol.trim().toUpperCase();
    const matches = (item: SearchSymbolItem) => isVerifiedSymbolMatch(item, upper);
    if (searchUniverse.some(matches) || recentSecurities.some((item) => item.symbol.toUpperCase() === upper)) return true;
    const settled = await Promise.allSettled([searchSymbols(upper, selectedMarket), fetchCryptoSearch(upper)]);
    // If search itself is unavailable, do not block navigation on it.
    if (settled.every((r) => r.status === "rejected")) return true;
    return settled.some((r) => r.status === "fulfilled" && Array.isArray(r.value) && r.value.some(matches));
  };

  const submitCommand = async (rawCommand?: string) => {
    const command = (rawCommand ?? value).trim();
    if (!command) return;

    const parsed = parseCommand(command);
    if (parsed.kind === "natural-language" && command.includes(" ")) {
      void handleAiQuery(command);
      setValue("");
      setPreview(null);
      commitHistory(command);
      return;
    }

    setNotice(null);
    if (parsed.kind === "ticker" || parsed.kind === "ticker-function") {
      const known = await isKnownSymbol(parsed.ticker);
      if (!known) {
        setNotice(t("No symbol or command matches \"{query}\".", { query: parsed.ticker }));
        triggerFlash("error");
        return;
      }
    }

    setLoading(true);
    setIsOpen(false);
    setReverseSearchOpen(false);
    setAiOpen(false);
    try {
      const result = await onExecute(command);
      if (result.ok) {
        commitHistory(command);
        commitRecentSecurity(command);
        setValue("");
        setPreview(null);
        triggerFlash("success");
      } else {
        triggerFlash("error");
      }
    } catch {
      triggerFlash("error");
    } finally {
      setLoading(false);
    }
  };

  const getActiveSuggestion = () => suggestions[selectedIndexRef.current];

  const submitSuggestion = (suggestion: CommandSuggestion) => {
    if (suggestion.kind === "ticker" && suggestion.market) {
      useSettingsStore.getState().setSelectedMarket(suggestion.market === "NSE" ? "NSE" : "NASDAQ");
    }
    void submitCommand(suggestion.command);
  };

  return (
    <div
      ref={rootRef}
      className="relative z-40 border-b border-terminal-border bg-[#0D1117]/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-[#0D1117]/88"
      role={isOpen || aiOpen ? "dialog" : undefined}
      aria-modal={isOpen || aiOpen ? true : undefined}
      aria-label={t("Command palette")}
      onKeyDown={(event) => {
        if (event.key !== "Tab" || (!isOpen && !aiOpen)) return;
        const focusable = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ) ?? [],
        ).filter((element) => element.offsetParent !== null || element === inputRef.current);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <div
        className={[
          "relative flex items-center gap-2 rounded-sm border bg-[#161B22] px-2 py-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.02)]",
          flashState === "success"
            ? "border-emerald-500 shadow-[0_0_0_1px_rgba(16,185,129,0.35)]"
            : flashState === "error"
              ? "border-rose-500 shadow-[0_0_0_1px_rgba(244,63,94,0.35)]"
              : focused
                ? "border-[#FF6B00] shadow-[0_0_0_1px_rgba(255,107,0,0.28)]"
                : "border-terminal-border",
        ].join(" ")}
      >
        <Search className="h-4 w-4 shrink-0 text-terminal-muted" />
        <input
          ref={inputRef}
          value={value}
          onFocus={() => {
            setFocused(true);
            setIsOpen(true);
            setSelectedIndex(0);
            selectedIndexRef.current = 0;
          }}
          onBlur={() => {
            setFocused(false);
            setTimeout(() => {
              setIsOpen(false);
              setPreview(null);
            }, 100);
          }}
          onChange={(e) => {
            setValue(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIsOpen(true);
              setSelectedIndex((idx) => {
                const next = suggestions.length ? (idx + 1) % suggestions.length : 0;
                selectedIndexRef.current = next;
                return next;
              });
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setIsOpen(true);
              setSelectedIndex((idx) => {
                const next = suggestions.length ? (idx - 1 + suggestions.length) % suggestions.length : 0;
                selectedIndexRef.current = next;
                return next;
              });
              return;
            }
            if (e.key === "Enter") {
              e.preventDefault();
              const currentSuggestion = getActiveSuggestion();
              if (isOpen && currentSuggestion) {
                submitSuggestion(currentSuggestion);
              } else {
                void submitCommand();
              }
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              closeCommandPalette(true);
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="h-8 min-w-0 flex-1 bg-transparent px-0 text-sm text-terminal-text outline-none placeholder:text-[#6E7681] ot-type-data"
          style={{ caretColor: "#FF6B00", fontFamily: '"Fira Code", var(--ot-font-data)' }}
          placeholder={t("Type ticker, command, or search... (Ctrl+G)")}
          aria-label={t("Command bar")}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls="command-bar-suggestions"
          aria-activedescendant={isOpen && suggestions[selectedIndex] ? `command-bar-suggestion-${selectedIndex}` : undefined}
          autoComplete="off"
        />
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-terminal-accent" /> : null}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void submitCommand()}
          className="inline-flex h-8 items-center rounded-sm border border-emerald-500/40 bg-emerald-500/15 px-3 ot-type-label text-emerald-400 hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500/40"
        >
          {t("GO")}
        </button>
      </div>

      {focused && (previewLoading || preview) && value.trim() ? (
        <div className="pointer-events-none absolute right-3 top-[calc(100%+4px)] z-[55] w-[280px] overflow-hidden rounded-sm border border-terminal-border bg-[#0F141B]/98 shadow-2xl">
          <div className="flex items-center justify-between border-b border-terminal-border px-3 py-2 text-[10px] uppercase tracking-[0.16em] text-terminal-muted">
            <span>{t("Security Preview")}</span>
            {preview ? <span>{preview.marketLabel}</span> : null}
          </div>
          <div className="space-y-3 p-3">
            {previewLoading && !preview ? (
              <div className="flex items-center gap-2 text-xs text-terminal-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-terminal-accent" />
                {t("Loading preview...")}
              </div>
            ) : preview ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="ot-type-data text-sm text-terminal-text">{preview.symbol}</div>
                    <div className="truncate text-[11px] text-terminal-muted">{preview.name}</div>
                  </div>
                  <div className="text-right">
                    <div className="ot-type-data text-sm text-terminal-text">{formatPreviewPrice(preview.price)}</div>
                    <div className={preview.changePercent != null && preview.changePercent < 0 ? "text-[11px] text-terminal-neg" : "text-[11px] text-terminal-pos"}>
                      {formatPreviewChange(preview.changePercent)}
                    </div>
                  </div>
                </div>
                <SparklineCell
                  points={preview.sparkline}
                  width={254}
                  height={42}
                  ariaLabel={t("{symbol} preview sparkline", { symbol: preview.symbol })}
                  emptyLabel={t("No sparkline data")}
                  className="ot-sparkline"
                />
                <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-terminal-muted">
                  <span>{preview.assetClassLabel}</span>
                  <span>{t("5D Trend")}</span>
                </div>
              </>
            ) : (
              <div className="text-xs text-terminal-muted">{t("No preview available for the current query.")}</div>
            )}
          </div>
        </div>
      ) : null}

      {/* AI Response Panel */}
      {aiOpen && (
        <div className="absolute left-3 right-3 top-[calc(100%+4px)] z-50 overflow-hidden rounded-sm border border-terminal-border bg-[#0D1117] shadow-2xl">
          <div className="flex items-center justify-between border-b border-terminal-border bg-terminal-accent/10 px-3 py-2">
            <div className="flex items-center gap-2 text-xs font-bold text-terminal-accent">
              <Sparkles size={14} />
              {t("AI RESEARCH COPILOT")}
            </div>
            <button onClick={() => setAiOpen(false)} className="text-terminal-muted hover:text-terminal-text" aria-label={t("Close AI response")}>
              <X size={14} />
            </button>
          </div>

          <div className="max-h-[400px] overflow-auto p-4">
            {thinking ? (
              <AiThinking variant="block" activity="thinking" label={t("Working out what you asked…")} />
            ) : aiResult ? (
              <div className="space-y-4">
                <div className="text-sm leading-relaxed text-terminal-text">
                  {aiResult.explanation}
                </div>

                {aiResult.type === 'data_table' && aiResult.data && (
                  <div className="mt-2 overflow-x-auto rounded border border-terminal-border">
                    <table className="w-full text-left text-xs font-mono">
                      <thead className="bg-terminal-bg-accent text-terminal-muted">
                        <tr>
                          <th className="px-2 py-1">{t("TICKER")}</th>
                          <th className="px-2 py-1 text-right">{t("PRICE")}</th>
                          <th className="px-2 py-1 text-right">{t("CHG%")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-terminal-border/50">
{/* Backend returns raw Yahoo quotes (regularMarketPrice / regularMarketChangePercent). */}
{(Array.isArray(aiResult.data) ? (aiResult.data as unknown as { symbol: string; last?: number; changePct?: number; regularMarketPrice?: number; regularMarketChangePercent?: number }[]) : []).map((row, i: number) => {
                          const last = row.last ?? row.regularMarketPrice ?? 0;
                          const changePct = row.changePct ?? row.regularMarketChangePercent ?? 0;
                          return (
                           <tr key={i} className="hover:bg-terminal-accent/5">
                             <td className="px-2 py-1 font-bold text-terminal-accent">{row.symbol}</td>
                             <td className="px-2 py-1 text-right">{last.toFixed(2)}</td>
                             <td className={`px-2 py-1 text-right ${(changePct >= 0 ? 'text-terminal-pos' : 'text-terminal-neg')}`}>
                               {changePct.toFixed(2)}%
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {aiResult.type === 'screener_results' && Array.isArray(aiResult.data) && aiResult.data.length > 0 && (
                  <div className="mt-2 overflow-x-auto rounded border border-terminal-border">
                    <table className="w-full text-left text-[11px] font-mono leading-tight">
                      <thead className="bg-terminal-bg-accent text-terminal-muted border-b border-terminal-border">
                        <tr>
                          <th className="px-2 py-1 uppercase tracking-wider">{t("Symbol")}</th>
                          <th className="px-2 py-1 uppercase tracking-wider">{t("Sector")}</th>
                          <th className="px-2 py-1 text-right uppercase tracking-wider">{t("Mkt Cap")}</th>
                          <th className="px-2 py-1 text-right uppercase tracking-wider">{t("P/E")}</th>
                          <th className="px-2 py-1 text-right uppercase tracking-wider">{t("ROE")}</th>
                          <th className="px-2 py-1 text-right uppercase tracking-wider">{t("1Y %")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-terminal-border/20">
                        {aiResult.data.map((row: any, i: number) => {
                          const pick = (...keys: string[]) => {
                            for (const k of keys) {
                              const v = row?.[k];
                              if (v !== undefined && v !== null && v !== "") return v;
                            }
                            return undefined;
                          };
                          const num = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "-");
                          const compact = (v: any) => {
                            if (typeof v !== "number" || !Number.isFinite(v)) return "-";
                            const a = Math.abs(v);
                            if (a >= 1e12) return `${(v / 1e12).toFixed(1)}T`;
                            if (a >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
                            if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
                            return v.toFixed(0);
                          };
                          const chg1y = pick("price_change_1y", "returns_1y");
                          return (
                            <tr key={i} className="hover:bg-terminal-accent/10">
                              <td className="px-2 py-1 font-bold text-terminal-accent">{pick("symbol", "ticker") ?? "-"}</td>
                              <td className="px-2 py-1 text-terminal-text">{pick("sector") ?? "-"}</td>
                              <td className="px-2 py-1 text-right">{compact(pick("market_cap", "mcap"))}</td>
                              <td className="px-2 py-1 text-right">{num(pick("pe_ratio", "pe"))}</td>
                              <td className="px-2 py-1 text-right">{num(pick("roe", "roe_pct"))}</td>
                              <td className={`px-2 py-1 text-right ${typeof chg1y === "number" && chg1y < 0 ? "text-terminal-neg" : "text-terminal-pos"}`}>
                                {typeof chg1y === "number" ? `${chg1y.toFixed(1)}%` : "-"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {aiResult.type === 'screener_results' && (!Array.isArray(aiResult.data) || aiResult.data.length === 0) && (
                  <div className="rounded border border-terminal-border bg-terminal-bg p-2 text-xs text-terminal-muted">
                    {t('No matching stocks. Try simpler criteria, e.g. "tech stocks with PE under 25".')}
                  </div>
                )}

                {aiResult.type === 'chart_command' && (
                  <div className="flex items-center gap-2 rounded border border-terminal-pos/30 bg-terminal-pos/10 p-2 text-xs text-terminal-pos">
                    <ArrowRight size={14} />
                    {t("Navigated to requested chart.")}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {notice ? (
        <div role="status" className="mt-1 px-1 text-[11px] text-terminal-warn">
          {notice}
        </div>
      ) : null}

      {isOpen && (suggestions.length > 0 || searchingTickers) ? (
        <div id="command-bar-suggestions" role="listbox" aria-label={t("Command suggestions")} className="absolute left-3 right-3 top-[calc(100%-2px)] z-50 mt-1 overflow-hidden rounded-sm border border-terminal-border bg-[#0F141B] shadow-2xl">
          <div className="flex items-center justify-between border-b border-terminal-border px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-terminal-muted">
            <div className="inline-flex items-center gap-2">
              {reverseSearchOpen ? <History className="h-3.5 w-3.5" /> : <CommandIcon className="h-3.5 w-3.5" />}
              <span>{reverseSearchOpen ? t("Reverse History Search (Ctrl+R)") : t("Suggestions")}</span>
            </div>
            <span>{searchingTickers ? t("Searching...") : t("Enter to GO")}</span>
          </div>
          <div className="max-h-72 overflow-auto py-1">
            {suggestions.map((item, idx) => (
              <button
                key={item.key}
                id={`command-bar-suggestion-${idx}`}
                role="option"
                aria-selected={idx === selectedIndex}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => submitSuggestion(item)}
                className={`grid w-full grid-cols-[auto_1fr_auto] items-center gap-2 px-2 py-1.5 text-left ${
                  idx === selectedIndex ? "bg-[#1A2332]" : "hover:bg-terminal-panel"
                }`}
              >
                <span
                  className={`inline-flex h-5 items-center rounded-sm border px-1.5 text-[10px] ot-type-label ${
                    item.kind === "function"
                      ? "border-[#FF6B00]/40 text-[#FF6B00]"
                      : item.kind === "hint"
                        ? "border-violet-500/35 text-violet-300"
                        : item.kind === "disambiguation"
                          ? "border-amber-500/35 text-amber-300"
                      : item.kind === "recent"
                        ? "border-terminal-border text-terminal-muted"
                        : "border-sky-500/30 text-sky-400"
                  }`}
                >
                  {t(item.key === "ask-ai" ? "AI" : item.kind === "function" ? "FN" : item.kind === "hint" ? "FUNC" : item.kind === "disambiguation" ? "ASSET" : item.kind === "recent" ? "HIST" : "SYM")}
                </span>
                <span className="min-w-0">
                <span className="block truncate ot-type-data text-xs text-terminal-text">{item.title}</span>
                  <span className="block truncate text-[11px] text-terminal-muted">{t(item.subtitle)}</span>
                </span>
                {"price" in item && item.price != null ? (
                  <span className="ot-type-data text-xs text-terminal-muted">{item.price.toFixed(2)}</span>
                ) : item.kind === "function" || item.kind === "hint" || item.kind === "disambiguation" || item.kind === "recent" ? (
                  <span className="ot-type-data text-xs text-terminal-muted">{item.command}</span>
                ) : (
                  <span aria-hidden className="ot-type-data text-xs text-terminal-muted" />
                )}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
