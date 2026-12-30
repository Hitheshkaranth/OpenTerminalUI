import { useValuation, useDCF } from "../../hooks/useStocks";
import { formatCompactMoney, formatMoney, formatPct } from "../../utils/formatters";
import { useT } from "../../i18n";

type Props = {
  ticker: string;
};

type Format = (value: number) => string;

/** Company-size amounts: crore for INR, $4.1T style otherwise. */
function largeMoney(currency: string | null): Format {
  return (value) => (currency?.toUpperCase() === "INR" ? formatMoney(value, currency) : formatCompactMoney(value, currency));
}

const percent: Format = (fraction) => formatPct(fraction * 100);

function Cell({ label, value, format, reason, color = "text-terminal-text" }: { label: string; value: number | null | undefined; format: Format; reason: string; color?: string }) {
  return (
    <div className="rounded border border-terminal-border bg-terminal-bg px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-terminal-muted">{label}</div>
      {value == null ? (
        <>
          <div className="mt-1 font-semibold text-terminal-muted">—</div>
          <div className="mt-1 text-terminal-muted">{reason}</div>
        </>
      ) : (
        <div className={`mt-1 font-semibold tabular-nums ${color}`}>{format(value)}</div>
      )}
    </div>
  );
}

export function ValuationPanel({ ticker }: Props) {
  const t = useT();
  const { data: relative, isLoading: relLoading, error: relError } = useValuation(ticker);
  const { data: dcf, isLoading: dcfLoading, error: dcfError } = useDCF(ticker);

  const loading = relLoading || dcfLoading;
  const error = relError || dcfError;
  const notAvailable = t("Not available");
  const hasDcf = dcf != null && [dcf.enterprise_value, dcf.equity_value, dcf.per_share_value, dcf.terminal_value].some((v) => v != null);
  const relativeReason = relative?.unavailable_reason;
  // The relative endpoint works from the share price, whose currency can differ from the statement
  // currency the DCF reports (an ADR, for example), and names none. So: plain numbers.
  const plain: Format = (value) => formatMoney(value, null);

  return (
    <div className="space-y-3">
      {loading && <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs text-terminal-muted">{t("Loading valuation...")}</div>}
      {error && <div className="rounded border border-terminal-neg bg-terminal-neg/10 p-3 text-xs text-terminal-neg">{t("Failed to load valuation")}</div>}

      {dcf && (
        <div className="rounded border border-terminal-border bg-terminal-panel p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("DCF (Auto)")}</div>
            <span className="rounded border border-terminal-border bg-terminal-bg px-2 py-0.5 text-[11px] text-terminal-muted">{ticker.toUpperCase()}</span>
          </div>
          {dcf.unavailable_reason && (
            <div className="mb-2 text-xs text-terminal-text">
              {!hasDcf && t("No DCF value for this company:")} {t(dcf.unavailable_reason)}
            </div>
          )}
          {(hasDcf || !dcf.unavailable_reason) && (
            <div className="grid grid-cols-1 gap-2 text-xs md:grid-cols-2 lg:grid-cols-4">
              <Cell label={t("Enterprise Value")} value={dcf.enterprise_value} format={largeMoney(dcf.currency)} reason={notAvailable} />
              <Cell label={t("Equity Value")} value={dcf.equity_value} format={largeMoney(dcf.currency)} reason={notAvailable} />
              <Cell label={t("Per Share")} value={dcf.per_share_value} format={(v) => formatMoney(v, dcf.currency)} reason={notAvailable} />
              <Cell label={t("Terminal Value")} value={dcf.terminal_value} format={largeMoney(dcf.currency)} reason={notAvailable} />
            </div>
          )}
          {dcf.assumptions && (
            <div className="mt-3">
              <div className="mb-2 text-xs font-semibold text-terminal-muted">{t("Assumptions used")}</div>
              <div className="grid grid-cols-2 gap-2 text-xs lg:grid-cols-3">
                <Cell label={t("Starting free cash flow")} value={dcf.assumptions.base_fcf} format={largeMoney(dcf.currency)} reason={notAvailable} />
                <Cell label={t("Growth rate")} value={dcf.assumptions.growth_rate} format={percent} reason={notAvailable} />
                <Cell label={t("Discount rate")} value={dcf.assumptions.discount_rate} format={percent} reason={notAvailable} />
                <Cell label={t("Terminal growth")} value={dcf.assumptions.terminal_growth} format={percent} reason={notAvailable} />
                <Cell label={t("Net debt")} value={dcf.assumptions.net_debt} format={largeMoney(dcf.currency)} reason={notAvailable} />
                <Cell label={t("Forecast years")} value={dcf.assumptions.years} format={String} reason={notAvailable} />
              </div>
            </div>
          )}
        </div>
      )}

      {relative && (
        <div className="rounded border border-terminal-border bg-terminal-panel p-4">
          <div className="mb-3 text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Relative Valuation")}</div>
          {relativeReason ? (
            <div className="text-xs text-terminal-text">
              {t("No relative value for this company:")} {t(relativeReason)}
            </div>
          ) : (
          <div className="grid grid-cols-1 gap-2 text-xs md:grid-cols-2 lg:grid-cols-3">
            {relative.methods && Object.entries(relative.methods).map(([k, v]) => (
              <Cell key={k} label={t(k.replace(/_/g, " "))} value={v} format={plain} reason={notAvailable} />
            ))}
            <Cell label={t("Blended Fair Value")} value={relative.blended_fair_value} format={plain} reason={notAvailable} />
            <Cell
              label={t("Upside")}
              value={relative.upside_pct}
              format={formatPct}
              reason={notAvailable}
              color={(relative.upside_pct ?? 0) >= 0 ? "text-terminal-pos" : "text-terminal-neg"}
            />
          </div>
          )}
          {relative.blended_fair_value != null && (
            <div className="mt-2 text-xs text-terminal-muted">{t("Per share, in the currency the stock trades in.")}</div>
          )}
        </div>
      )}
    </div>
  );
}
