import { CASE_KEYS, type ValuationCase } from "../../api/underwriting";
import { useT } from "../../i18n";
import { formatDate } from "../../i18n/format";
import { CASE_LABELS, DASH, fmtPercent, fmtPerShare } from "./format";

/** The valuation frozen into a dossier: prices and values are those of the day it was saved. */
export function SavedCase({ saved }: { saved: ValuationCase }) {
  const t = useT();
  const { assumptions, valuation } = saved;
  const cell = "border-b border-terminal-border py-2 text-right";
  return (
    <section className="dossier-thesis">
      <h3>{t("Saved valuation case")}</h3>
      <p className="text-sm text-terminal-muted">
        {t("Saved {date} at a price of {price}. These figures do not change with later prices.", {
          date: formatDate(new Date(saved.saved_at), { month: "short", day: "numeric", year: "numeric" }),
          price: fmtPerShare(saved.price, saved.price_currency),
        })}
      </p>
      <table className="mt-3 w-full max-w-2xl text-sm">
        <thead>
          <tr className="text-terminal-muted">
            <th scope="col" className="py-2 text-left font-normal">{t("Case@@underwrite")}</th>
            <th scope="col" className="py-2 text-right font-normal">{t("Value per share")}</th>
            <th scope="col" className="py-2 text-right font-normal">{t("Vs price then")}</th>
            <th scope="col" className="py-2 text-right font-normal">{t("Growth, % a year")}</th>
          </tr>
        </thead>
        <tbody>
          {CASE_KEYS.map((key) => {
            const result = valuation.cases?.[key];
            return (
              <tr key={key}>
                <th scope="row" className="border-b border-terminal-border py-2 text-left font-normal">{t(CASE_LABELS[key])}</th>
                <td className={cell}>{result ? fmtPerShare(result.value_per_share, saved.statement_currency) : DASH}</td>
                <td className={cell}>{fmtPercent(result?.upside, true)}</td>
                <td className={cell}>{fmtPercent(assumptions.cases[key].growth)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-sm text-terminal-muted">
        {t("Discount rate {rate}, terminal growth {growth}, statements to {date}.", {
          rate: fmtPercent(assumptions.discount_rate),
          growth: fmtPercent(assumptions.terminal_growth),
          date: saved.fiscal_end ?? DASH,
        })}
      </p>
    </section>
  );
}
