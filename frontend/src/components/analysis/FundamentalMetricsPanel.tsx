import { useScores } from "../../hooks/useStocks";
import { formatMoney } from "../../utils/formatters";
import { useT } from "../../i18n";
import { altmanZone, measure, percent, piotroskiMeasure, piotroskiNote, type Measure } from "./ScoreCard";

type Props = {
  ticker: string;
};

function Tile({ label, value, note, color = "" }: { label: string; value: Measure; note?: string | null; color?: string }) {
  const small = value.reason ?? note;
  return (
    <div className="rounded border border-terminal-border bg-terminal-panel p-3">
      <div className="text-xs text-terminal-muted">{label}</div>
      <div className={`mt-1 text-sm font-semibold ${value.text === null ? "text-terminal-muted" : color}`}>{value.text ?? "—"}</div>
      {small && <div className="mt-1 text-xs text-terminal-muted">{small}</div>}
    </div>
  );
}

function Row({ label, value }: { label: string; value: Measure }) {
  return (
    <div>
      {label} {value.text ?? <span className="text-terminal-muted">— {value.reason}</span>}
    </div>
  );
}

export function FundamentalMetricsPanel({ ticker }: Props) {
  const t = useT();
  const { data, isLoading: loading, error } = useScores(ticker);

  const altman = data && measure(t, data, "altman_z_score", data.altman_z_score, (v) => v.toFixed(2));
  const zone = altman && altman.text !== null && data.altman_z_score !== null ? altmanZone(data.altman_z_score) : null;
  const points = (v: number) => `${v.toFixed(2)}%`;
  const times = (v: number) => `${v.toFixed(2)}x`;

  return (
    <div className="space-y-3">
      {loading && <div className="text-xs text-terminal-muted">{t("Loading fundamental metrics...")}</div>}
      {error && <div className="rounded border border-terminal-neg bg-terminal-neg/10 p-3 text-xs text-terminal-neg">{t("Failed to load fundamental metrics")}</div>}
      {data && altman && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile label={t("Piotroski F-Score")} value={piotroskiMeasure(t, data)} note={piotroskiNote(t, data)} />
            <Tile label={t("Altman Z-Score")} value={altman} note={zone && t(zone.label)} color={zone?.color} />
            <Tile label={t("Graham Number")} value={measure(t, data, "graham_number", data.graham_number, (v) => formatMoney(v, data.currency))} />
            <Tile label={t("PEG Ratio")} value={measure(t, data, "peg_ratio", data.peg_ratio, (v) => v.toFixed(2))} />
            <Tile label={t("Earnings yield + ROIC")} value={measure(t, data, "magic_formula_rank", data.magic_formula_rank, percent)} />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
              <div className="mb-2 text-sm font-semibold">{t("DuPont Analysis")}</div>
              <Row label={t("Profit Margin:")} value={measure(t, data, "dupont_analysis.profit_margin", data.dupont_analysis.profit_margin, percent)} />
              <Row label={t("Asset Turnover:")} value={measure(t, data, "dupont_analysis.asset_turnover", data.dupont_analysis.asset_turnover, times)} />
              <Row label={t("Equity Multiplier:")} value={measure(t, data, "dupont_analysis.equity_multiplier", data.dupont_analysis.equity_multiplier, times)} />
              <Row label={t("ROE:")} value={measure(t, data, "dupont_analysis.roe", data.dupont_analysis.roe, percent)} />
            </div>
            <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
              <div className="mb-2 text-sm font-semibold">{t("Cash & Growth")}</div>
              <Row
                label={t("Cash Conversion Cycle:")}
                value={measure(t, data, "cash_conversion_cycle", data.cash_conversion_cycle, (v) => t("{days} days", { days: v.toFixed(0) }))}
              />
              <Row label={t("FCF Yield:")} value={measure(t, data, "fcf_yield_pct", data.fcf_yield_pct, points)} />
              <Row label={t("Revenue CAGR (3Y):")} value={measure(t, data, "cagr.revenue_3y_pct", data.cagr.revenue_3y_pct, points)} />
              <Row label={t("Profit CAGR (3Y):")} value={measure(t, data, "cagr.profit_3y_pct", data.cagr.profit_3y_pct, points)} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
