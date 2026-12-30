import { CASE_KEYS, type Assumptions, type CaseKey, type Valuation } from "../../api/underwriting";
import { useT } from "../../i18n";
import { CASE_LABELS, fmtPercent, fmtPerShare } from "./format";
import { NUMBER_CELL, ROW_HEAD, TABLE_HEAD } from "./tableStyles";

const UNCERTAINTY = {
  low: "Low uncertainty",
  medium: "Medium uncertainty",
  high: "High uncertainty",
  very_high: "Very high uncertainty",
} as const;

const RANGE = {
  below_bear: "The price is below the bear case.",
  inside_range: "The price is inside the bear to bull range.",
  above_bull: "The price is above the bull case.",
} as const;

// Different shapes, so the cases can be told apart without colour.
const MARKER: Record<CaseKey, string> = { bear: "\u25BC", base: "\u25C6", bull: "\u25B2" };
const LABEL_WIDTH = 27;

/** Position of a value on a scale that always contains every case and the price. */
export function scalePosition(value: number, values: number[]): number {
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  if (span <= 0) return 50;
  return 5 + ((value - low) / span) * 90;
}

export function RiskRewardBar({ valuation, assumptions }: { valuation: Valuation; assumptions: Assumptions }) {
  const t = useT();
  const { price, currency } = valuation;
  const cases = CASE_KEYS.map((key) => ({
    key,
    value: valuation.cases[key].value_per_share,
    upside: valuation.cases[key].upside,
    weight: assumptions.cases[key].weight,
  }));
  const totalWeight = cases.reduce((sum, item) => sum + item.weight, 0);
  const caseValues = cases.map((item) => item.value);
  const values = price == null ? caseValues : [...caseValues, price];
  const at = (value: number) => scalePosition(value, values);
  const left = at(Math.min(...caseValues));
  const right = at(Math.max(...caseValues));
  const crossesZero = Math.min(...values) < 0 && Math.max(...values) > 0;

  // Labels that would collide move to the next line.
  const rowEnds: number[] = [];
  const labels = [...cases]
    .sort((a, b) => a.value - b.value)
    .map((item) => {
      const position = at(item.value);
      // Near an edge the label grows inwards from its marker instead of being centred on it.
      const shift = position < LABEL_WIDTH / 2 ? 0 : position > 100 - LABEL_WIDTH / 2 ? -100 : -50;
      const center = position + (shift === 0 ? 1 : shift === -100 ? -1 : 0) * (LABEL_WIDTH / 2);
      let row = rowEnds.findIndex((end) => center - end >= LABEL_WIDTH);
      if (row < 0) row = rowEnds.length;
      rowEnds[row] = center;
      return { ...item, position, shift, row };
    });
  const summary = [
    ...cases.map((item) => `${t(CASE_LABELS[item.key])} ${fmtPerShare(item.value, currency)}`),
    price == null ? t("No comparable price") : `${t("Price")} ${fmtPerShare(price, currency)}`,
  ].join(", ");

  return (
    <div className="grid content-start gap-3">
      <div role="img" aria-label={summary} data-testid="risk-reward-bar" className="relative pt-6">
        {price != null ? (
          <span
            className="absolute top-0 -translate-x-1/2 whitespace-nowrap ot-type-data text-[11px] font-semibold text-terminal-text"
            style={{ left: `${Math.min(86, Math.max(14, at(price)))}%` }}
          >
            {t("Price")} {fmtPerShare(price, currency)}
          </span>
        ) : null}
        <div className="relative h-8">
          <div className="absolute inset-x-0 top-1/2 h-px bg-terminal-border" />
          <div
            className="absolute top-1/2 h-2 -translate-y-1/2 rounded-sm bg-terminal-muted opacity-40"
            style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}
          />
          {crossesZero ? (
            <div className="absolute inset-y-1 border-l border-dashed border-terminal-muted" style={{ left: `${at(0)}%` }} title={t("Zero value")} />
          ) : null}
          {cases.map((item) => (
            <span
              key={item.key}
              data-testid={`marker-${item.key}`}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-sm leading-none text-terminal-text"
              style={{ left: `${at(item.value)}%` }}
            >
              {MARKER[item.key]}
            </span>
          ))}
          {price != null ? (
            <div data-testid="marker-price" className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-terminal-accent" style={{ left: `${at(price)}%` }} />
          ) : null}
        </div>
        <div className="relative" style={{ height: `${rowEnds.length * 1.25}rem` }}>
          {labels.map((item) => (
            <span
              key={item.key}
              className="absolute whitespace-nowrap ot-type-ui text-[11px] text-terminal-muted"
              style={{ left: `${item.position}%`, top: `${item.row * 1.25}rem`, transform: `translateX(${item.shift}%)` }}
            >
              <span className="text-[9px]">{MARKER[item.key]}</span> {t(CASE_LABELS[item.key])}
            </span>
          ))}
        </div>
      </div>

      <table className="w-full border-collapse" aria-label={t("Value per share by case")}>
        <thead>
          <tr className="border-b border-terminal-border">
            <th scope="col" className={`${TABLE_HEAD} text-left`}>{t("Case@@underwrite")}</th>
            <th scope="col" className={`${TABLE_HEAD} text-right`}>{t("Value per share")}</th>
            <th scope="col" className={`${TABLE_HEAD} text-right`}>{t("vs price")}</th>
            <th scope="col" className={`${TABLE_HEAD} text-right`}>{t("Weight@@case")}</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((item) => (
            <tr key={item.key} className="border-b border-terminal-border">
              <th scope="row" className={ROW_HEAD}>{t(CASE_LABELS[item.key])}</th>
              <td className={NUMBER_CELL}>{fmtPerShare(item.value, currency)}</td>
              <td className={NUMBER_CELL}>{fmtPercent(item.upside, true)}</td>
              <td className={NUMBER_CELL}>{fmtPercent(totalWeight > 0 ? item.weight / totalWeight : null)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className={ROW_HEAD}>{t("Weighted@@case")}</th>
            <td className={NUMBER_CELL}>{fmtPerShare(valuation.weighted_value, currency)}</td>
            <td className={NUMBER_CELL}>{fmtPercent(valuation.weighted_upside, true)}</td>
            <td className={NUMBER_CELL}>{fmtPercent(1)}</td>
          </tr>
        </tbody>
      </table>

      <div className="grid gap-1 ot-type-ui text-[11px] text-terminal-muted">
        <p>{valuation.range_position ? t(RANGE[valuation.range_position]) : price == null
              ? t("There is no price in the statement currency, so the cases are not compared with it.")
              : t("The case values are not in ascending order, so no range is given.")}</p>
        {valuation.uncertainty ? (
          <p>
            {t(UNCERTAINTY[valuation.uncertainty])}
            {valuation.spread != null ? `: ${t("the gap between bull and bear is {spread} of the base case.", { spread: fmtPercent(valuation.spread) })}` : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
