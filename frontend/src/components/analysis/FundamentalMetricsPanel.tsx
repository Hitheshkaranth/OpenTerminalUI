import { useScores } from "../../hooks/useStocks";
import { formatPct } from "../../utils/formatters";
import { useT } from "../../i18n";

type Props = {
  ticker: string;
};

function fmt(value: number | undefined, digits = 2): string {
  return typeof value === "number" ? value.toFixed(digits) : "-";
}

export function FundamentalMetricsPanel({ ticker }: Props) {
  const t = useT();
  const { data, isLoading: loading, error } = useScores(ticker);

  return (
    <div className="space-y-3">
      {loading && <div className="text-xs text-terminal-muted">{t("Loading fundamental metrics...")}</div>}
      {error && <div className="rounded border border-terminal-neg bg-terminal-neg/10 p-3 text-xs text-terminal-neg">{t("Failed to load fundamental metrics")}</div>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded border border-terminal-border bg-terminal-panel p-3">
              <div className="text-xs text-terminal-muted">{t("Piotroski F-Score")}</div>
              <div className="mt-1 text-sm font-semibold">{fmt(data.piotroski_f_score, 0)} / 9</div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-panel p-3">
              <div className="text-xs text-terminal-muted">{t("Altman Z-Score")}</div>
              <div className="mt-1 text-sm font-semibold">{fmt(data.altman_z_score)}</div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-panel p-3">
              <div className="text-xs text-terminal-muted">{t("Graham Number")}</div>
              <div className="mt-1 text-sm font-semibold">{fmt(data.graham_number)}</div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-panel p-3">
              <div className="text-xs text-terminal-muted">{t("PEG Ratio")}</div>
              <div className="mt-1 text-sm font-semibold">{fmt(data.peg_ratio)}</div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-panel p-3">
              <div className="text-xs text-terminal-muted">{t("Magic Formula Rank")}</div>
              <div className="mt-1 text-sm font-semibold">{fmt(data.magic_formula_rank, 0)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
              <div className="mb-2 text-sm font-semibold">{t("DuPont Analysis")}</div>
              <div>{t("Profit Margin:")} {formatPct(data.dupont_analysis.profit_margin * 100)}</div>
              <div>{t("Asset Turnover:")} {fmt(data.dupont_analysis.asset_turnover, 4)}</div>
              <div>{t("Equity Multiplier:")} {fmt(data.dupont_analysis.equity_multiplier, 4)}</div>
              <div>{t("ROE:")} {formatPct(data.dupont_analysis.roe * 100)}</div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
              <div className="mb-2 text-sm font-semibold">{t("Cash & Growth")}</div>
              <div>{t("Cash Conversion Cycle: {days} days", { days: fmt(data.cash_conversion_cycle) })}</div>
              <div>{t("FCF Yield:")} {formatPct(data.fcf_yield_pct)}</div>
              <div>{t("Revenue CAGR (3Y):")} {formatPct(data.cagr.revenue_3y_pct)}</div>
              <div>{t("Profit CAGR (3Y):")} {formatPct(data.cagr.profit_3y_pct)}</div>
            </div>
          </div>

          <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
            <div className="mb-2 text-sm font-semibold">{t("DVM Score")}</div>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
              <div>{t("Durability:")} {fmt(data.dvm_score.durability, 1)}</div>
              <div>{t("Valuation:")} {fmt(data.dvm_score.valuation, 1)}</div>
              <div>{t("Momentum:")} {fmt(data.dvm_score.momentum, 1)}</div>
              <div>{t("Overall:")} {fmt(data.dvm_score.overall, 1)}</div>
              <div>{t("Band:")} {data.dvm_score.band || "-"}</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
