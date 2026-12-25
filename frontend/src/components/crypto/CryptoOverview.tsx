import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchCryptoCoinDetail, fetchCryptoMarkets, type CryptoMarketRow } from "../../api/client";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { useT } from "../../i18n";

function pctClass(v: number): string {
  return v >= 0 ? "text-terminal-pos" : "text-terminal-neg";
}

function fmt(v: number, maxDigits = 2): string {
  return Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: maxDigits }) : "-";
}

export function CryptoOverview() {
  const t = useT();
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("all");
  const [selectedSymbol, setSelectedSymbol] = useState("BTC-USD");

  const marketsQuery = useQuery({
    queryKey: ["crypto", "overview", query, sector],
    queryFn: () =>
      fetchCryptoMarkets({
        limit: 80,
        q: query.trim() || undefined,
        sector: sector === "all" ? undefined : sector,
        sortBy: "market_cap",
        sortOrder: "desc",
      }),
    staleTime: 20_000,
    refetchInterval: 20_000,
  });

  const selected = useMemo(() => {
    const rows = marketsQuery.data || [];
    return rows.find((row) => row.symbol === selectedSymbol) ?? rows[0] ?? null;
  }, [marketsQuery.data, selectedSymbol]);

  const detailQuery = useQuery({
    queryKey: ["crypto", "coin-detail", selected?.symbol],
    queryFn: () => fetchCryptoCoinDetail(selected?.symbol || "BTC-USD"),
    enabled: Boolean(selected?.symbol),
    staleTime: 20_000,
    refetchInterval: 20_000,
  });

  const rows: CryptoMarketRow[] = marketsQuery.data || [];

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <TerminalPanel title={t("Crypto Overview")} subtitle={t("Market board + filters")} bodyClassName="space-y-3 xl:col-span-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search coin")}
            className="min-w-[220px] rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs text-terminal-text"
          />
          <select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs text-terminal-text"
          >
            <option value="all">{t("All sectors")}</option>
            <option value="L1">L1</option>
            <option value="DeFi">DeFi</option>
            <option value="Memes">{t("Memes")}</option>
            <option value="AI">AI</option>
            <option value="Gaming">{t("Gaming")}</option>
            <option value="RWA">RWA</option>
          </select>
        </div>

        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className="text-terminal-muted">
              <tr>
                <th className="text-left">{t("Symbol")}</th>
                <th className="text-right">{t("Price")}</th>
                <th className="text-right">24h</th>
                <th className="text-right">{t("Volume")}</th>
                <th className="pl-4 text-left">{t("Sector")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.symbol} className="border-t border-terminal-border/50">
                  <td>
                    <button
                      type="button"
                      className={`hover:underline ${selected?.symbol === row.symbol ? "text-terminal-accent" : "text-terminal-text"}`}
                      onClick={() => setSelectedSymbol(row.symbol)}
                    >
                      {row.symbol}
                    </button>
                  </td>
                  <td className="text-right">{fmt(row.price, 4)}</td>
                  <td className={`text-right ${pctClass(row.change_24h)}`}>{row.change_24h.toFixed(2)}%</td>
                  <td className="text-right">{fmt(Math.round(row.volume_24h), 0)}</td>
                  <td className="pl-4">{row.sector}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TerminalPanel>

      <TerminalPanel title={t("Coin Detail")} subtitle={selected?.symbol || t("Select a coin")} bodyClassName="space-y-2">
        {!detailQuery.data ? (
          <div className="text-xs text-terminal-muted">{t("Loading detail...")}</div>
        ) : (
          <>
            <div className="text-xs text-terminal-text">{detailQuery.data.name}</div>
            <div className="text-2xl text-terminal-accent">{fmt(detailQuery.data.price, 4)}</div>
            <div className={`text-xs ${pctClass(detailQuery.data.change_24h)}`}>{detailQuery.data.change_24h.toFixed(2)}%</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <div className="text-terminal-muted">{t("24h High")}</div>
                <div>{fmt(detailQuery.data.high_24h, 4)}</div>
              </div>
              <div>
                <div className="text-terminal-muted">{t("24h Low")}</div>
                <div>{fmt(detailQuery.data.low_24h, 4)}</div>
              </div>
              <div>
                <div className="text-terminal-muted">{t("Volume")}</div>
                <div>{fmt(Math.round(detailQuery.data.volume_24h), 0)}</div>
              </div>
              <div>
                <div className="text-terminal-muted">{t("Mkt Cap")}</div>
                <div>{fmt(Math.round(detailQuery.data.market_cap), 0)}</div>
              </div>
            </div>
            <div className="text-xs text-terminal-muted">
              {t("Sparkline points:")} {detailQuery.data.sparkline.length}
            </div>
          </>
        )}
      </TerminalPanel>
    </div>
  );
}
