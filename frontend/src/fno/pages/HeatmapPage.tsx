import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { fetchHeatmapIV, fetchHeatmapOI } from "../api/fnoApi";
import { extractApiErrorMessage } from "../../api/base";
import { useT } from "../../i18n";

type Mode = "oi" | "iv" | "volume" | "pcr";

type HeatCell = {
  name: string;
  size: number;
  value: number;
  color: string;
  extra: string;
  pending?: boolean;
};

// Neutral grey for symbols whose chain fetch failed/returned nothing — never a
// green/red reading derived from a fake 0.
const NO_DATA_COLOR = "#8a94a6";

const getPcrColor = (pcr: number) => {
  if (pcr >= 1.5) return "#00e676";
  if (pcr >= 1.0) return "#00c176";
  if (pcr >= 0.7) return "#ff8a80";
  return "#ff1744";
};

const getIvColor = (rank: number) => {
  if (rank >= 75) return "#ff1744";
  if (rank >= 50) return "#ff8a80";
  if (rank >= 25) return "#00c176";
  return "#00e676";
};

const getOiColor = (pe: number, ce: number) => {
  const ratio = (pe + 1) / (ce + 1);
  if (ratio >= 1.5) return "#00e676";
  if (ratio >= 1.0) return "#00c176";
  if (ratio >= 0.7) return "#ff8a80";
  return "#ff1744";
};

/** Simple CSS-grid treemap approximation — avoids Recharts Treemap internals crash */
function HeatGrid({ cells, onCellClick }: { cells: HeatCell[]; onCellClick: (name: string) => void }) {
  const t = useT();
  if (!cells.length) return null;
  const maxSize = Math.max(...cells.map((c) => c.size), 1);
  return (
    <div className="flex flex-wrap gap-1 h-full w-full overflow-hidden p-1">
      {cells.map((cell) => {
        const pctOfMax = cell.size / maxSize;
        // Minimum 60px, scale up to ~300px based on relative size
        const side = Math.max(60, Math.round(60 + pctOfMax * 240));
        return (
          <div
            key={cell.name}
            className="flex flex-col items-start justify-start rounded cursor-pointer overflow-hidden flex-shrink-0 select-none transition-opacity hover:opacity-80"
            style={{
              background: cell.color,
              width: `${side}px`,
              height: `${Math.round(side * 0.65)}px`,
              padding: "6px 8px",
              minWidth: 60,
              minHeight: 40,
            }}
            title={`${cell.name}\n${cell.extra}`}
            onClick={() => onCellClick(cell.name)}
          >
            <span className="font-bold text-[#05070b] leading-tight" style={{ fontSize: Math.max(10, Math.min(14, side / 7)) }}>
              {cell.name}
            </span>
            <span className="text-[#05070b] opacity-80 leading-tight" style={{ fontSize: Math.max(9, Math.min(12, side / 8)) }}>
              {Number.isFinite(cell.value) ? Number(cell.value).toFixed(2) : cell.pending ? t("Loading…") : t("No data")}
            </span>
            {side > 100 && (
              <span className="text-[#05070b] opacity-60 mt-0.5 leading-tight" style={{ fontSize: 9 }}>
                {cell.extra}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function HeatmapPage() {
  const t = useT();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("oi");

  // Poll quickly while the server is still warming some symbols, then settle to once a minute.
  const pollWhilePending = (items: Array<{ pending?: boolean }> | undefined) =>
    items?.some((r) => r.pending) ? 5_000 : 60_000;
  const oiQuery = useQuery({
    queryKey: ["fno-heatmap-oi"],
    queryFn: fetchHeatmapOI,
    staleTime: 60_000,
    refetchInterval: (query) => pollWhilePending(query.state.data),
  });
  const ivQuery = useQuery({
    queryKey: ["fno-heatmap-iv"],
    queryFn: fetchHeatmapIV,
    staleTime: 60_000,
    refetchInterval: (query) => pollWhilePending(query.state.data),
  });

  const data = useMemo((): HeatCell[] => {
    if (mode === "iv") {
      return (ivQuery.data ?? []).map((r) => {
        const atmIv = typeof r.atm_iv === "number" && r.atm_iv > 0 ? r.atm_iv : Number.NaN;
        const rank = typeof r.iv_rank === "number" ? r.iv_rank : null;
        const hasData = Number.isFinite(atmIv);
        return {
          name: r.symbol,
          size: hasData ? atmIv : 0.01,
          value: atmIv,
          color: !hasData ? NO_DATA_COLOR : rank == null ? NO_DATA_COLOR : getIvColor(rank),
          extra: hasData ? t("IV Rank: {rank}", { rank: rank == null ? "—" : rank.toFixed(1) }) : r.pending ? t("Loading…") : t("No data"),
          pending: !hasData && r.pending === true,
        };
      });
    }
    return (oiQuery.data ?? []).map((r) => {
      const hasData = r.available !== false && typeof r.ce_oi_total === "number" && typeof r.pe_oi_total === "number";
      const peOpts = Number(r.pe_oi_total ?? 0);
      const ceOpts = Number(r.ce_oi_total ?? 0);
      const oi = ceOpts + peOpts;
      const pcr = typeof r.pcr_oi === "number" ? r.pcr_oi : Number.NaN;
      const proxyVolume = oi;
      const selectedValue = !hasData ? Number.NaN : mode === "pcr" ? pcr : mode === "volume" ? proxyVolume : oi;
      const color = !hasData
        ? NO_DATA_COLOR
        : mode === "pcr"
          ? Number.isFinite(pcr) ? getPcrColor(pcr) : NO_DATA_COLOR
          : getOiColor(peOpts, ceOpts);
      return {
        name: r.symbol,
        size: Number.isFinite(selectedValue) ? Math.max(Math.abs(selectedValue), 0.01) : 0.01,
        value: selectedValue,
        color,
        extra: hasData
          ? `PCR: ${Number.isFinite(pcr) ? pcr.toFixed(2) : "—"} | CE: ${ceOpts.toLocaleString()} | PE: ${peOpts.toLocaleString()}`
          : r.pending ? t("Loading…") : t("No data"),
        pending: !hasData && r.pending === true,
      };
    });
  }, [mode, ivQuery.data, oiQuery.data, t]);

  const activeQuery = mode === "iv" ? ivQuery : oiQuery;
  const isLoading = activeQuery.isLoading;
  // Keep showing the last good tiles if a background refresh fails.
  const isError = activeQuery.isError && !activeQuery.data;
  const pendingCount = data.filter((cell) => cell.pending).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded border border-terminal-border bg-terminal-panel px-3 py-2 text-xs">
        <span className="uppercase text-terminal-muted">{t("Mode")}</span>
        {(["oi", "iv", "volume", "pcr"] as const).map((m) => (
          <button
            key={m}
            className={`rounded border px-2 py-1 ${mode === m ? "border-terminal-accent text-terminal-accent" : "border-terminal-border text-terminal-muted"}`}
            onClick={() => setMode(m)}
          >
            {m.toUpperCase()}
          </button>
        ))}
        {/* The heatmap always covers the tracked NSE F&O list, independent of the selected symbol. */}
        <span className="ml-auto text-terminal-muted">{t("Universe: NSE F&O · Grey = no data · Click a tile to view option chain")}</span>
      </div>

      <div className="rounded border border-terminal-border bg-terminal-panel p-3">
        <div className="h-[560px] w-full">
          {isLoading ? (
            <div className="flex h-full items-center justify-center text-terminal-muted text-sm animate-pulse">
              {t("Loading heatmap data… The first load after a quiet period can take up to 20 seconds.")}
            </div>
          ) : isError ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-terminal-neg text-sm">
              <span className="text-2xl">⚠</span>
              <span>{t("Failed to load heatmap data.")}</span>
              <span className="text-xs text-terminal-muted">{extractApiErrorMessage(activeQuery.error, t("request failed"))}</span>
              <button
                className="mt-1 rounded border border-terminal-border px-2 py-1 text-xs text-terminal-text"
                onClick={() => void activeQuery.refetch()}
              >
                {t("Retry")}
              </button>
            </div>
          ) : data.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-terminal-muted text-sm">
              <span className="text-3xl">📊</span>
              <span>{t("No heatmap data available.")}</span>
              <span className="text-xs">{t("Connect a live Kite API key to stream F&O open interest data.")}</span>
            </div>
          ) : (
            <div className="flex h-full flex-col">
              {pendingCount > 0 ? (
                <div role="status" className="px-1 pb-1 text-xs text-terminal-muted animate-pulse">
                  {t("Still loading {count} of {total} symbols. Tiles fill in automatically.", { count: pendingCount, total: data.length })}
                </div>
              ) : null}
              <div className="min-h-0 flex-1">
                <HeatGrid cells={data} onCellClick={(name) => navigate(`/fno?symbol=${encodeURIComponent(name)}`)} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
