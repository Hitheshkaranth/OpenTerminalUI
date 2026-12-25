import { useEffect, useState } from "react";
import { TerminalTable, type TerminalTableColumn } from "../terminal/TerminalTable";
import { getAccessToken } from "../../api/base";
import { useT } from "../../i18n";

interface CommonHolding {
  symbol: string;
  name: string;
  weight: number;
}

interface OverlapData {
  tickers: string[];
  overlap_pct: number;
  common_holdings: CommonHolding[];
}

interface Props {
  tickers: string[];
}

export function OverlapAnalysis({ tickers }: Props) {
  const t = useT();
  const [data, setData] = useState<OverlapData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tickers.length < 2) return;

    let cancelled = false;
    const fetchOverlap = async () => {
      setLoading(true);
      setError(null);
      try {
        const token = getAccessToken();
        const response = await fetch(`/api/etf/overlap?tickers=${encodeURIComponent(tickers.join(","))}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!response.ok) throw new Error(`Failed to load overlap (${response.status})`);
        const payload = await response.json();
        if (cancelled) return;
        setData(payload);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchOverlap();
    return () => {
      cancelled = true;
    };
  }, [tickers]);

  const columns: TerminalTableColumn<CommonHolding>[] = [
    {
      key: "symbol",
      label: t("Symbol"),
      sortable: true,
      sortValue: (h) => h.symbol,
      render: (h) => <span className="font-medium text-terminal-accent">{h.symbol}</span>,
    },
    {
      key: "name",
      label: t("Name"),
      sortable: true,
      sortValue: (h) => h.name,
      render: (h) => <span className="truncate text-terminal-text">{h.name}</span>,
    },
    {
      key: "weight",
      label: t("Overlap Weight (%)"),
      align: "right",
      sortable: true,
      sortValue: (h) => (Number.isFinite(h.weight) ? h.weight : null),
      render: (h) => <span className="text-terminal-text">{Number.isFinite(h.weight) ? `${h.weight.toFixed(2)}%` : "-"}</span>,
    },
  ];

  if (tickers.length < 2) return <div className="p-4 text-center text-terminal-muted">{t("Select at least two ETFs for overlap analysis")}</div>;
  if (loading) return <div className="p-4 text-center text-terminal-muted">{t("Loading overlap analysis...")}</div>;
  if (error) return <div className="p-4 text-center text-terminal-neg">{t(error)}</div>;
  if (!data) return null;

  return (
    <div className="rounded border border-terminal-border bg-terminal-panel p-1">
      <div className="mb-2 px-3 py-2 flex justify-between items-center">
        <div className="text-xs font-semibold uppercase tracking-wider text-terminal-muted">
          {t("Overlap: {tickers}", { tickers: data.tickers.join(" vs ") })}
        </div>
        <div className="text-sm font-bold text-terminal-accent">
          {Number.isFinite(data.overlap_pct) ? `${data.overlap_pct.toFixed(2)}%` : "-"} {t("Overlap")}
        </div>
      </div>
      <TerminalTable
        columns={columns}
        rows={data.common_holdings}
        rowKey={(h) => h.symbol}
        emptyText={t("No common holdings found")}
        density="compact"
      />
    </div>
  );
}
