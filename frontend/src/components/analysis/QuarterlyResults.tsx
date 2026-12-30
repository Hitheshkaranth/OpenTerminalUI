import React, { useMemo } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useDisplayCurrency } from "../../hooks/useDisplayCurrency";
import { useFinancials } from "../../hooks/useStocks";
import { useT } from "../../i18n";

interface QuarterlyResultsProps {
  ticker: string;
}

/** A figure the provider did not report stays null, so the chart leaves a gap instead of drawing 0. */
export function quarterlyChartData(rows: Record<string, unknown>[], scale: (value: number) => number) {
  const periods = Object.keys(rows[0] ?? {}).filter((key) => key !== "metric");
  return periods.slice(0, 8).reverse().map((period) => {
    const reported = (metric: string): number | null => {
      const raw = rows.find((row) => String(row.metric || "").toLowerCase() === metric)?.[period];
      return raw == null || raw === "" || !Number.isFinite(Number(raw)) ? null : Number(raw);
    };
    const sales = reported("revenue");
    const profit = reported("net income");
    const operating = reported("operating income");
    return {
      period,
      salesScaled: sales === null ? null : scale(sales),
      netProfitScaled: profit === null ? null : scale(profit),
      opm: sales && operating !== null ? (operating / sales) * 100 : null,
    };
  });
}

export const QuarterlyResults: React.FC<QuarterlyResultsProps> = ({ ticker }) => {
  const t = useT();
  const { data, isLoading, error } = useFinancials(ticker, "quarterly");
  const { financialUnit, scaleFinancialAmount } = useDisplayCurrency();

  const chartData = useMemo(
    () => quarterlyChartData(data?.income_statement ?? [], scaleFinancialAmount),
    [data, scaleFinancialAmount],
  );

  if (isLoading) return <div className="h-64 animate-pulse rounded border border-terminal-border bg-terminal-panel"></div>;
  if (error) return <div className="text-terminal-neg">{t("Failed to load quarterly data")}</div>;
  if (!chartData.length) return <div className="text-terminal-muted">{t("No quarterly data available")}</div>;

  return (
    <div className="rounded border border-terminal-border bg-terminal-panel p-4">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Quarterly Results")}</h3>
      </div>
      <div className="h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#2a2f3a" />
            <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{ fill: "#8e98a8", fontSize: 11 }} />
            <YAxis yAxisId="left" orientation="left" axisLine={false} tickLine={false} tick={{ fill: "#8e98a8", fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(0)} ${financialUnit}`} />
            <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{ fill: "#8e98a8", fontSize: 11 }} unit="%" />
            <Tooltip
              formatter={(value: number | string | undefined, name: string | number | undefined) => {
                const key = String(name || "");
                if (key === t("OPM %") || key.includes("OPM")) {
                  return [`${Number(value ?? 0).toFixed(2)}%`, key];
                }
                // Values are already currency-converted and scaled; re-running formatFinancialCompact
                // would convert the currency a second time (e.g. NSE stock shown in USD).
                const scaled = Number(value ?? 0);
                if (!Number.isFinite(scaled)) return ["-", key];
                const usd = financialUnit === "M";
                const amount = scaled.toLocaleString(usd ? "en-US" : "en-IN", { maximumFractionDigits: 2 });
                return [`${usd ? "$" : "\u20b9"} ${amount} ${financialUnit}`, key];
              }}
              contentStyle={{ borderRadius: "4px", border: "1px solid #2a2f3a", background: "#0c0f14", color: "#d8dde7" }}
            />
            <Legend wrapperStyle={{ color: "#d8dde7" }} />
            <Bar yAxisId="left" dataKey="salesScaled" name={t("Sales ({unit})", { unit: financialUnit })} fill="#ff9f1a" radius={[4, 4, 0, 0]} barSize={20} />
            <Bar yAxisId="left" dataKey="netProfitScaled" name={t("Net Profit ({unit})", { unit: financialUnit })} fill="#00c176" radius={[4, 4, 0, 0]} barSize={20} />
            <Line yAxisId="right" type="monotone" dataKey="opm" name={t("OPM %")} stroke="#26c6da" strokeWidth={2} dot={{ r: 4 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
