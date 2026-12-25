import { useEffect, useState } from "react";
import { TerminalTable, type TerminalTableColumn } from "../terminal/TerminalTable";
import { getAccessToken } from "../../api/base";
import { useT } from "../../i18n";
import { formatCurrency } from "../../lib/format";

interface FlowPoint {
  date: string;
  net_flow: number;
}

interface FlowData {
  ticker: string;
  flows: FlowPoint[];
}

interface Props {
  ticker: string;
}

export function FlowTracker({ ticker }: Props) {
  const t = useT();
  const [data, setData] = useState<FlowData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ticker) return;

    let cancelled = false;
    const fetchFlows = async () => {
      setLoading(true);
      setError(null);
      try {
        const token = getAccessToken();
        const response = await fetch(`/api/etf/flows?ticker=${encodeURIComponent(ticker)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!response.ok) throw new Error(`Failed to load flows (${response.status})`);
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

    fetchFlows();
    return () => {
      cancelled = true;
    };
  }, [ticker]);

  const columns: TerminalTableColumn<FlowPoint>[] = [
    {
      key: "date",
      label: t("Date"),
      sortable: true,
      sortValue: (f) => f.date,
      render: (f) => <span className="text-terminal-muted">{f.date}</span>,
    },
    {
      key: "net_flow",
      label: t("Net Flow ($M)"),
      align: "right",
      sortable: true,
      sortValue: (f) => (Number.isFinite(f.net_flow) ? f.net_flow : null),
      render: (f) => (
        <span className={f.net_flow >= 0 ? "text-terminal-pos" : "text-terminal-neg"}>
          {f.net_flow >= 0 ? "+" : ""}{f.net_flow.toFixed(2)}M
        </span>
      ),
    },
  ];

  if (loading) return <div className="p-4 text-center text-terminal-muted">{t("Loading flows...")}</div>;
  if (error) return <div className="p-4 text-center text-terminal-neg">{t(error)}</div>;
  if (!data) return null;

  return (
    <div className="rounded border border-terminal-border bg-terminal-panel p-1">
      <div className="mb-2 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-terminal-muted">
        {t("Fund Flows: {ticker} (Last 30 Days)", { ticker })}
      </div>
      <TerminalTable
        columns={columns}
        rows={data.flows}
        rowKey={(f) => f.date}
        emptyText={t("Fund flow provider is not configured. No observed flow data is available.")}
        density="compact"
      />
    </div>
  );
}
