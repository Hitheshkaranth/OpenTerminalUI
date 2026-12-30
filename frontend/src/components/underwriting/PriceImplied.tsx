import type { Valuation } from "../../api/underwriting";
import { useT } from "../../i18n";
import { backendText, DASH, fmtPercent, fmtPerShare } from "./format";
import { HEADING } from "./tableStyles";

function Figure({ label, value, large = false }: { label: string; value: string; large?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-terminal-border py-1.5 last:border-b-0">
      <dt className="ot-type-ui text-[11px] text-terminal-muted">{label}</dt>
      <dd className={`shrink-0 ot-type-data tabular-nums text-terminal-text ${large ? "text-xl font-semibold" : "text-xs"}`}>{value}</dd>
    </div>
  );
}

export function PriceImplied({ valuation }: { valuation: Valuation }) {
  const t = useT();
  const { implied, value_stack: stack, currency } = valuation;
  const roe = implied.variable === "roe";
  return (
    <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
      <section className="min-w-0">
        <h3 className={HEADING}>{roe ? t("Return on equity in the price") : t("Growth in the price")}</h3>
        <dl className="mt-1">
          <Figure large label={roe ? t("ROE the price implies") : t("Yearly growth the price implies")} value={fmtPercent(implied.value)} />
          <Figure label={t("Your base case")} value={fmtPercent(implied.base)} />
          <Figure label={t("Company history")} value={fmtPercent(implied.history)} />
        </dl>
        <p className="mt-2 ot-type-ui text-[11px] leading-snug text-terminal-muted">{backendText(implied.text, t, [currency])}</p>
      </section>
      <section className="min-w-0">
        <h3 className={HEADING}>{t("What the value is made of, per share")}</h3>
        {stack ? (
          <>
            <dl className="mt-1">
              <Figure label={t("Value with no growth")} value={fmtPerShare(stack.no_growth_value, currency)} />
              <Figure label={t("Value growth adds in the base case")} value={fmtPerShare(stack.growth_value, currency)} />
              <Figure label={t("What the price pays for growth")} value={fmtPerShare(stack.price_for_growth, currency)} />
            </dl>
            <p className="mt-2 ot-type-ui text-[11px] leading-snug text-terminal-muted">
              {stack.price_for_growth == null
                ? t("There is no comparable price, so the part paid for growth is not shown.")
                : t("The price less the no-growth value is what the market pays for growth. Compare it with the value growth adds in your base case.")}
            </p>
          </>
        ) : (
          <p className="mt-2 ot-type-ui text-[11px] text-terminal-muted">{DASH} {t("The split between current earnings and growth is not available for this company.")}</p>
        )}
      </section>
    </div>
  );
}
