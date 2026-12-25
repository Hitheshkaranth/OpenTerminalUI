import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { IntelligenceTimeline } from "../components/dashboard/IntelligenceTimeline";
import { TerminalButton } from "../components/terminal/TerminalButton";
import { TerminalInput } from "../components/terminal/TerminalInput";
import { useSettingsStore } from "../store/settingsStore";
import { useStockStore } from "../store/stockStore";
import { normalizeTicker } from "../utils/ticker";
import {
  fetchIdeasTimeline,
  marketFromDesk,
  type TimelineEvent,
  type Market,
} from "../api/ideasThemes";
import { fetchIntelligenceTimeline, type IntelligenceTimelineItem } from "../api/intelligence";
import { searchSymbols } from "../api/marketData";
import type { SearchSymbolItem } from "../api/types";
import { useT } from "../i18n";

const LIMIT = 40;

function toIdeaKind(kind: TimelineEvent["kind"]): IntelligenceTimelineItem["kind"] {
  switch (kind) {
    case "insider":
      return "insider";
    case "results":
      return "earnings";
    case "analysis":
      return "model_signal";
    default:
      return "event";
  }
}

function toTimelineItem(event: TimelineEvent, index: number): IntelligenceTimelineItem {
  const symbol = String(event.symbol || "").toUpperCase();
  return {
    id: `idea-${event.kind}-${symbol}-${index}-${String(event.headline).slice(0, 40)}`,
    kind: toIdeaKind(event.kind),
    title: event.headline || (symbol ? `Idea — ${symbol}` : "Idea"),
    symbol: symbol || undefined,
    source: "Ideas",
    timestamp: event.date || undefined,
    url: event.source_url || undefined,
  };
}

/** Epoch ms for a date-only ("2026-12-20") or full ISO timestamp; 0 when unparseable. */
export function timelineTimestampMs(value: string | undefined | null): number {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  // A bare date is read as UTC midnight; anything with a time part is parsed as-is.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sortItems(items: IntelligenceTimelineItem[]): IntelligenceTimelineItem[] {
  return items
    .concat()
    .sort((left, right) => timelineTimestampMs(right.timestamp) - timelineTimestampMs(left.timestamp));
}

/** Which desk a ticker belongs to, from its own listing (country/exchange), not the global selector. */
export function marketForListing(hit: SearchSymbolItem | undefined, fallback: Market): Market {
  if (!hit) return fallback;
  const country = String(hit.country_code || "").toUpperCase();
  if (country === "IN") return "IN";
  if (country === "US") return "US";
  const exchange = String(hit.exchange || "").toUpperCase();
  if (exchange === "NSE" || exchange === "BSE") return "IN";
  if (exchange) return "US";
  return fallback;
}

export function IntelligenceTimelinePage() {
  const t = useT();
  const navigate = useNavigate();
  const selectedMarket = useSettingsStore((state) => state.selectedMarket);
  const storeTicker = useStockStore((state) => state.ticker);
  const [draft, setDraft] = useState(storeTicker || "AAPL");
  const [symbol, setSymbol] = useState(normalizeTicker(storeTicker || "AAPL"));
  const symbols = useMemo(() => [symbol].filter(Boolean), [symbol]);

  const deskMarket: Market = useMemo(() => marketFromDesk(selectedMarket), [selectedMarket]);
  const [symbolMarket, setSymbolMarket] = useState<{ symbol: string; market: Market } | null>(null);
  const [merged, setMerged] = useState<IntelligenceTimelineItem[] | null>(null);
  const [loading, setLoading] = useState(true);

  // Resolve the ticker's own market (RELIANCE → India even on the US desk).
  useEffect(() => {
    let active = true;
    if (!symbol) {
      setSymbolMarket({ symbol, market: deskMarket });
      return;
    }
    void searchSymbols(symbol, selectedMarket)
      .then((rows) => {
        const hit = (rows ?? []).find((row) => normalizeTicker(row.ticker) === symbol);
        if (active) setSymbolMarket({ symbol, market: marketForListing(hit, deskMarket) });
      })
      .catch(() => {
        if (active) setSymbolMarket({ symbol, market: deskMarket });
      });
    return () => {
      active = false;
    };
  }, [symbol, selectedMarket, deskMarket]);

  const market: Market | null = symbolMarket && symbolMarket.symbol === symbol ? symbolMarket.market : null;

  useEffect(() => {
    if (!market) return;
    let active = true;
    setMerged(null);
    setLoading(true);

    void Promise.allSettled([
      fetchIntelligenceTimeline({ market, symbol, symbols, limit: LIMIT }),
      fetchIdeasTimeline({ symbols, market, limit: LIMIT }),
    ])
      .then((results) => {
        if (!active) return;
        const [baseResult, ideasResult] = results;
        const base: IntelligenceTimelineItem[] = baseResult.status === "fulfilled" ? baseResult.value : [];
        const ideaItems: IntelligenceTimelineItem[] =
          ideasResult.status === "fulfilled"
            ? ideasResult.value.map((event, index) => toTimelineItem(event, index))
            : [];
        setMerged(sortItems([...ideaItems, ...base]));
      })
      .catch(() => {
        if (!active) return;
        setMerged([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [market, symbol, symbols]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSymbol(normalizeTicker(draft));
  };

  return (
    <div className="h-full min-h-0 overflow-auto bg-terminal-bg p-3 font-mono md:p-4">
      <div className="mb-3 rounded-sm border border-terminal-border bg-terminal-panel/80 p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="ot-type-panel-title uppercase tracking-[0.16em] text-terminal-accent">{t("Intelligence")}</p>
            <h1 className="mt-1 text-xl font-semibold uppercase tracking-[0.12em] text-terminal-text">{t("Unified Timeline")}</h1>
            <p className="mt-1 max-w-3xl text-sm text-terminal-muted">
              {t("Market-aware US and India feed for news, alerts, corporate events, insider flow, earnings, model signals, ideas, and validated runs.")}
            </p>
          </div>
          <form className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto_auto]" onSubmit={onSubmit}>
            <TerminalInput value={draft} onChange={(event) => setDraft(event.target.value.toUpperCase())} placeholder={t("Ticker")} />
            <TerminalButton type="submit" variant="accent">{t("Load")}</TerminalButton>
            <TerminalButton type="button" onClick={() => navigate("/equity/alerts")}>{t("Add Alert")}</TerminalButton>
          </form>
        </div>
      </div>

      <div className="mb-2 flex items-center gap-2 text-[11px] text-terminal-muted">
        {loading || !market ? <span>{t("Freshening…")}</span> : <span>{t("Live · {market} desk · {symbol}", { market, symbol: symbol || "—" })}</span>}
      </div>

      <IntelligenceTimeline
        market={market ?? deskMarket}
        symbol={symbol}
        symbols={symbols}
        limit={LIMIT}
        items={merged ?? undefined}
        onAddAlert={() => navigate("/equity/alerts")}
        onOpenScreener={() => navigate("/equity/screener")}
      />
    </div>
  );
}

export default IntelligenceTimelinePage;