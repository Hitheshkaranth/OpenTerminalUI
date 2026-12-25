import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";

import { fetchInsiderStock } from "../../api/client";
import { TradingChart } from "../chart/TradingChart";
import { DenseTable } from "../terminal/DenseTable";
import { TerminalBadge } from "../terminal/TerminalBadge";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { useStockHistory } from "../../hooks/useStocks";
import type { ChartPoint, CorporateEvent, InsiderTrade } from "../../types";
import { useT } from "../../i18n";

function formatCurrency(value: number | null | undefined): string {
  if (value == null) return "-"; // Number(null) is 0 — don't show missing values as $0
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "-";
  return `$${numeric.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function SummaryTile({ label, value, positive }: { label: string; value: string; positive?: boolean | null }) {
  return (
    <div className="rounded-sm border border-terminal-border bg-terminal-bg px-3 py-2">
      <div className="ot-type-label text-terminal-muted">{label}</div>
      <div
        className={`mt-1 text-lg ${
          positive == null ? "text-terminal-text" : positive ? "text-terminal-pos" : "text-terminal-neg"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function toContextEvent(trade: InsiderTrade, t: (text: string, vars?: Record<string, string | number>) => string): CorporateEvent {
  const isBuy = trade.type === "buy";
  return {
    symbol: trade.symbol,
    event_type: "insider_trade",
    title: `${isBuy ? t("Buy") : t("Sell")} · ${trade.insider_name}`,
    description: t(isBuy ? "{who} bought {qty} shares" : "{who} sold {qty} shares", { who: trade.designation || t("Insider"), qty: Number(trade.quantity || 0).toLocaleString("en-US") }),
    event_date: trade.date,
    value: trade.value != null ? formatCurrency(trade.value) : null,
    source: t("Insider Activity"),
    impact: isBuy ? "positive" : "negative",
  };
}

export function InsiderStockDetail({ ticker }: { ticker: string }) {
  const t = useT();
  const insiderQuery = useQuery({
    queryKey: ["insider", "stock", ticker],
    queryFn: () => fetchInsiderStock(ticker, 365),
    staleTime: 60_000,
  });
  const historyQuery = useStockHistory(ticker, "1y", "1d");

  const trades = insiderQuery.data?.trades ?? [];
  const summary = insiderQuery.data?.summary;
  const contextEvents = useMemo(() => trades.slice(0, 40).map((trade) => toContextEvent(trade, t)), [trades, t]);

  return (
    <div className="grid gap-2">
      <div className="grid gap-2 md:grid-cols-4">
        <SummaryTile label={t("Total Buys")} value={formatCurrency(summary?.total_buys)} positive />
        <SummaryTile label={t("Total Sells")} value={formatCurrency(summary?.total_sells)} positive={false} />
        <SummaryTile label={t("Net Insider Flow")} value={formatCurrency(summary?.net_value)} positive={(summary?.net_value ?? 0) >= 0} />
        <SummaryTile label={t("Active Insiders")} value={String(summary?.insider_count ?? 0)} positive={null} />
      </div>

      <TerminalPanel title={t("Insider Timeline")} subtitle={t("{symbol} buys and sells over the last year", { symbol: ticker.toUpperCase() })}>
        <div className="h-[420px]">
          <TradingChart
            ticker={ticker.toUpperCase()}
            data={((historyQuery.data?.data ?? []) as ChartPoint[])}
            mode="candles"
            timeframe="1D"
            panelId={`security-hub-insider-${ticker.toUpperCase()}`}
            crosshairSyncGroupId="security-hub"
            contextEvents={contextEvents}
          />
        </div>
      </TerminalPanel>

      <TerminalPanel title={t("Insider Trades")} subtitle={t("Latest filings for the selected ticker")}>
        {insiderQuery.isLoading ? (
          <div className="rounded-sm border border-terminal-border bg-terminal-bg px-3 py-4 text-xs text-terminal-muted">
            {t("Loading insider activity...")}
          </div>
        ) : (
          <DenseTable
            id={`security-hub-insider-table-${ticker.toUpperCase()}`}
            rows={trades}
            columns={[
              { key: "date", title: t("Date"), type: "text", width: 120, sortable: true, getValue: (row) => row.date },
              {
                key: "insider_name",
                title: t("Insider"),
                type: "text",
                width: 200,
                sortable: true,
                render: (row) => (
                  <div className="flex flex-col">
                    <span>{row.insider_name}</span>
                    <span className="text-[10px] text-terminal-muted">{row.designation || t("Insider")}</span>
                  </div>
                ),
                getValue: (row) => row.insider_name,
              },
              {
                key: "type",
                title: t("Type"),
                width: 90,
                sortable: true,
                render: (row) => (
                  <TerminalBadge variant={row.type === "buy" ? "success" : "danger"}>{t(row.type.toUpperCase())}</TerminalBadge>
                ),
                getValue: (row) => row.type,
              },
              { key: "quantity", title: t("Qty"), type: "volume", align: "right", sortable: true, getValue: (row) => row.quantity },
              { key: "price", title: t("Price"), type: "currency", align: "right", sortable: true, getValue: (row) => row.price },
              {
                key: "value",
                title: t("Value"),
                type: "currency",
                align: "right",
                sortable: true,
                render: (row) => formatCurrency(row.value),
                getValue: (row) => row.value,
              },
              {
                key: "symbol",
                title: t("Security"),
                width: 140,
                render: (row) => (
                  <Link className="text-terminal-accent hover:underline" to={`/equity/security/${row.symbol}`}>
                    {row.symbol}
                  </Link>
                ),
                getValue: (row) => row.symbol,
              },
            ]}
            rowKey={(row, index) => `${row.symbol}-${row.insider_name}-${row.date}-${index}`}
            height={320}
          />
        )}
      </TerminalPanel>
    </div>
  );
}
