import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import type { SectionKey, UnderwritingMetric, UnderwritingOverview, Valuation } from "../../api/underwriting";
import { useT } from "../../i18n";
import { DASH, findMetric, fiscalYear, fmtMetric, fmtPercent, nullReason, type Translate } from "./format";

const RANGE_TEXT = {
  below_bear: "Price is below the bear case",
  inside_range: "Price is inside the bear to bull range",
  above_bull: "Price is above the bull case",
} as const;

function Direction({ metric }: { metric: UnderwritingMetric | undefined }) {
  const t = useT();
  const points = (metric?.series ?? []).filter((point) => point.value != null);
  if (points.length < 2) return <>{t("Too few years to show a direction")}</>;
  const first = points[0];
  const change = ((points[points.length - 1].value as number) - (first.value as number)) * 100;
  const year = fiscalYear(first.period);
  const flat = Math.abs(change) < 1;
  const Icon = flat ? ArrowRight : change > 0 ? ArrowUpRight : ArrowDownRight;
  const points1 = Math.abs(change).toFixed(1);
  return (
    <span className="inline-flex items-center gap-1">
      <Icon size={12} aria-hidden="true" className="shrink-0" />
      {flat
        ? t("Little changed since {year}", { year })
        : change > 0
          ? t("Up {points} points since {year}", { points: points1, year })
          : t("Down {points} points since {year}", { points: points1, year })}
    </span>
  );
}

function Answer({ title, measure, value, children }: { title: string; measure: string; value: string; children: ReactNode }) {
  return (
    <section className="min-w-0 border-b border-terminal-border py-3 first:pt-1 last:border-b-0 sm:border-b-0 sm:px-3 sm:py-1 sm:[&:nth-child(odd)]:pl-1 sm:[&:nth-child(even)]:border-l xl:border-l xl:first:border-l-0 xl:!pl-3">
      <h3 className="ot-type-label text-[11px] text-terminal-text">{title}</h3>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="ot-type-data text-2xl font-semibold text-terminal-text">{value}</span>
        <span className="ot-type-ui text-[11px] text-terminal-muted">{measure}</span>
      </p>
      <div className="mt-1 grid gap-0.5 ot-type-ui text-[11px] leading-snug text-terminal-muted">{children}</div>
    </section>
  );
}

function flagText(data: UnderwritingOverview, section: SectionKey, t: Translate) {
  const count = data.flags.filter((flag) => flag.section === section).length;
  if (count === 0) return t("No flags in cash quality");
  return count === 1 ? t("1 flag in cash quality") : t("{count} flags in cash quality", { count });
}

export function AnswerStrip({ data, valuation }: { data: UnderwritingOverview; valuation: Valuation | null }) {
  const t = useT();
  const returns = findMetric(data, data.financial ? "roe" : "roic");
  const conversion = findMetric(data, "fcf_conversion");
  const leverage = findMetric(data, "net_debt_to_ebitda");
  const cover = findMetric(data, "interest_cover");
  const upside = valuation?.cases.base.upside ?? null;
  const show = (metric: UnderwritingMetric | undefined) => (metric ? fmtMetric(metric.value, metric.unit, data.statement_currency) : DASH);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 sm:gap-y-4 xl:grid-cols-4" data-testid="answer-strip">
      <Answer title={t("Business@@underwrite")} measure={data.financial ? t("Return on equity") : t("Return on invested capital")} value={show(returns)}>
        {returns?.value == null ? <span>{nullReason(returns, t)}</span> : <Direction metric={returns} />}
      </Answer>
      <Answer title={t("Profits real?")} measure={t("Free cash flow / net income")} value={show(conversion)}>
        {conversion?.value == null ? <span>{nullReason(conversion, t)}</span> : null}
        {data.financial ? null : <span>{flagText(data, "earnings_quality", t)}</span>}
      </Answer>
      <Answer title={t("Balance sheet")} measure={t("Net debt / EBITDA")} value={show(leverage)}>
        {leverage?.value == null ? <span>{nullReason(leverage, t)}</span> : null}
        {cover?.value != null ? (
          <span>{t("Interest cover {value}", { value: show(cover) })}</span>
        ) : data.financial ? null : (
          <span>{t("Interest cover {value}", { value: DASH })} · {nullReason(cover, t)}</span>
        )}
      </Answer>
      <Answer title={t("Value vs price")} measure={t("Base case against price")} value={fmtPercent(upside, true)}>
        {valuation?.range_position ? (
          <span>{t(RANGE_TEXT[valuation.range_position])}</span>
        ) : (
          <span>{!valuation ? t("No valuation is available") : valuation.price == null ? t("No comparable price") : t("Case values are not in ascending order")}</span>
        )}
      </Answer>
    </div>
  );
}
