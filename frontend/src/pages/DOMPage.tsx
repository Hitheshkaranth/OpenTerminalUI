import { useEffect, useState } from "react";

import { DOMLadder } from "../components/market/DOMLadder";
import { TimeAndSales } from "../components/market/TimeAndSales";
import { useSettingsStore } from "../store/settingsStore";
import { useStockStore } from "../store/stockStore";
import type { DepthSnapshotResponse } from "../api/client";
import { useT } from "../i18n";

function formatPrice(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "--";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatSpread(spread: number, lastPrice: number): string {
  if (!Number.isFinite(spread) || !Number.isFinite(lastPrice) || lastPrice <= 0) return "--";
  return `${spread.toFixed(2)} / ${((spread / lastPrice) * 10_000).toFixed(1)} bps`;
}

export function DOMPage() {
  const t = useT();
  const selectedMarket = useSettingsStore((state) => state.selectedMarket);
  const ticker = useStockStore((state) => state.ticker);
  const stock = useStockStore((state) => state.stock);
  const setTicker = useStockStore((state) => state.setTicker);
  const loadTicker = useStockStore((state) => state.load);
  const [inputValue, setInputValue] = useState((ticker || "RELIANCE").toUpperCase());
  const [inputError, setInputError] = useState<string | null>(null);
  const [depthSnapshot, setDepthSnapshot] = useState<DepthSnapshotResponse | null>(null);
  // The symbol whose quote lookup has finished; until then we don't judge whether it exists.
  const [checkedTicker, setCheckedTicker] = useState<string | null>(null);

  const activeTicker = (ticker || "RELIANCE").toUpperCase();

  useEffect(() => {
    setInputValue((ticker || "RELIANCE").toUpperCase());
  }, [ticker]);

  useEffect(() => {
    let cancelled = false;
    setCheckedTicker(null);
    setDepthSnapshot(null);
    void loadTicker().finally(() => {
      if (!cancelled) setCheckedTicker(activeTicker);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTicker, loadTicker, selectedMarket]);

  const submitSymbol = () => {
    const next = inputValue.trim().toUpperCase();
    if (!next) {
      setInputError(t("Enter a symbol"));
      return;
    }
    setInputError(null);
    setTicker(next);
  };

  // The store keeps the previous snapshot when a lookup fails, so only trust it for this symbol.
  const stockForTicker = stock && String(stock.ticker || "").toUpperCase() === activeTicker ? stock : null;
  const lookupDone = checkedTicker === activeTicker;
  const unknownSymbol = lookupDone && (!stockForTicker || (stockForTicker.current_price == null && !stockForTicker.company_name));
  const snapshotForTicker = depthSnapshot && String(depthSnapshot.symbol || "").toUpperCase() === activeTicker ? depthSnapshot : null;
  // Depth follows the instrument's own exchange, not whichever market the top bar has selected.
  const depthMarket = stockForTicker?.exchange || stockForTicker?.classification?.exchange || selectedMarket;
  const lastPrice = unknownSymbol ? Number.NaN : Number(stockForTicker?.current_price ?? snapshotForTicker?.last_price ?? Number.NaN);
  const changePct = Number(stockForTicker?.change_pct ?? 0);
  const previousClose = changePct !== -100 && lastPrice > 0 ? lastPrice / (1 + changePct / 100) : Number.NaN;
  const change = lastPrice - previousClose;
  const positive = change >= 0;

  return (
    <div className="h-full min-h-0 overflow-auto p-2">
      <div className="grid gap-2">
        <div className="rounded-sm border border-terminal-border bg-terminal-panel px-3 py-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.22em] text-terminal-muted">{t("Depth Of Market")}</div>
                <div className="mt-1 text-2xl font-semibold text-terminal-text">{activeTicker}</div>
              </div>
              <label className="flex flex-col gap-1 text-[10px] uppercase tracking-[0.18em] text-terminal-muted">
                <span>{t("Symbol")}</span>
                <div className="flex items-center gap-2">
                  <input
                    value={inputValue}
                    onChange={(event) => setInputValue(event.target.value.toUpperCase())}
                    aria-label={t("Symbol")}
                    aria-invalid={inputError ? true : undefined}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        submitSymbol();
                      }
                    }}
                    className="w-36 rounded-sm border border-terminal-border bg-terminal-bg px-2 py-1 font-mono text-terminal-text outline-none focus:border-terminal-accent"
                  />
                  <button
                    type="button"
                    onClick={submitSymbol}
                    className="rounded-sm border border-terminal-accent bg-terminal-accent/10 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-terminal-accent"
                  >
                    {t("Load")}
                  </button>
                </div>
                {inputError ? <span role="alert" className="normal-case tracking-normal text-terminal-neg">{inputError}</span> : null}
              </label>
            </div>
            <div className="grid gap-2 text-right sm:grid-cols-3">
              <div className="rounded-sm border border-terminal-border bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.18em] text-terminal-muted">{t("Last")}</div>
                <div className="mt-1 font-mono text-xl text-terminal-text">{formatPrice(lastPrice)}</div>
              </div>
              <div className="rounded-sm border border-terminal-border bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.18em] text-terminal-muted">{t("Change")}</div>
                <div className={`mt-1 font-mono text-xl ${!Number.isFinite(change) ? "text-terminal-muted" : positive ? "text-green-400" : "text-red-400"}`}>
                  {Number.isFinite(change) ? `${positive ? "+" : ""}${formatPrice(change)} (${positive ? "+" : ""}${changePct.toFixed(2)}%)` : "--"}
                </div>
              </div>
              <div className="rounded-sm border border-terminal-border bg-terminal-bg px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.18em] text-terminal-muted">{t("Spread")}</div>
                <div className="mt-1 font-mono text-lg text-terminal-text">
                  {formatSpread(snapshotForTicker?.spread ?? Number.NaN, snapshotForTicker?.last_price ?? lastPrice)}
                </div>
              </div>
              {snapshotForTicker?.synthetic ? (
                <div
                  className="rounded-sm border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                  title={snapshotForTicker.provenance?.note ?? t("Synthetic order book — no live depth provider is connected")}
                >
                  <div className="text-[10px] uppercase tracking-[0.18em] text-terminal-muted">{t("Book")}</div>
                  <div className="mt-1 font-mono text-lg text-amber-300">{t("SYNTHETIC")}</div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {unknownSymbol ? (
          <div role="alert" className="rounded-sm border border-terminal-neg/60 bg-terminal-neg/10 px-3 py-4 text-sm text-terminal-neg">
            <div className="font-semibold">{t("Unknown symbol: {symbol}", { symbol: activeTicker })}</div>
            <div className="mt-1 text-xs text-terminal-muted">
              {t("No quote was found for this symbol, so no order book is shown. Check the symbol and market, then load it again.")}
            </div>
          </div>
        ) : lookupDone ? (
          <div className="grid min-h-[920px] gap-2 xl:grid-cols-[1.5fr_1fr]">
            <DOMLadder
              symbol={activeTicker}
              market={depthMarket}
              refPrice={Number(stockForTicker?.current_price) > 0 ? Number(stockForTicker?.current_price) : undefined}
              className="min-h-[920px]"
              onSnapshot={setDepthSnapshot}
            />
            <TimeAndSales ticker={activeTicker} className="min-h-[920px]" />
          </div>
        ) : (
          <div className="rounded-sm border border-terminal-border bg-terminal-panel px-3 py-4 text-xs text-terminal-muted">
            {t("Loading {symbol}...", { symbol: activeTicker })}
          </div>
        )}
      </div>
    </div>
  );
}
