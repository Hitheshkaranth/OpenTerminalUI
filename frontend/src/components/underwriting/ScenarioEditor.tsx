import { useId } from "react";

import { CASE_KEYS, type CaseKey, type ValuationModel } from "../../api/underwriting";
import { useT } from "../../i18n";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalInput } from "../terminal/TerminalInput";
import { backendText, CASE_LABELS } from "./format";
import { CASE_FIELDS, parseField, parsePercent, type CaseField, type SharedField } from "./scenarioDraft";
import { HEADING, NOTICE, TABLE_HEAD } from "./tableStyles";
import type { Scenario } from "./useScenario";

const FIELD_LABELS: Record<CaseField, string> = {
  growth: "Revenue growth, % a year",
  margin: "Operating margin, %",
  ronic: "Return on new capital, %",
  roe: "Return on equity, %",
  fade_years: "Fade, years",
  weight: "Weight, %",
};
const SHARED_LABELS: Record<SharedField, string> = {
  discount_rate: "Discount rate, %",
  terminal_growth: "Terminal growth, %",
};
const MODEL_TEXT: Record<ValuationModel, string> = {
  fcff: "Growth holds for years 1 to 5 and the margin is reached in year 5. Growth and returns then fade over the years you set.",
  residual_income: "Residual income model for banks and insurers: book value plus returns earned above the discount rate. Growth and returns hold for years 1 to 5, then fade.",
};

// The API states these limits as fractions and field names; the editor shows percent.
const LIMITS: [RegExp, string][] = [
  [/^Weight: Input should be/, "Each weight must be between 0% and 100%."],
  [/^Fade years: Input should be/, "Fade years must be a whole number from 0 to 30."],
];

export function ScenarioEditor({ scenario, model }: { scenario: Scenario; model: ValuationModel }) {
  const t = useT();
  const id = useId();
  const { draft, setDraft, status, error, edited, reset, retry } = scenario;
  const label = (field: CaseField) =>
    t(field === "growth" && model === "residual_income" ? "Book value growth, % a year" : FIELD_LABELS[field]);
  const reason = (error ?? "")
    .split("; ")
    .map((part) => backendText(LIMITS.find(([pattern]) => pattern.test(part))?.[1] ?? part, t))
    .filter((part, index, all) => all.indexOf(part) === index)
    .join(" ");
  const setCase = (key: CaseKey, field: CaseField, value: string) =>
    setDraft({ ...draft, cases: { ...draft.cases, [key]: { ...draft.cases[key], [field]: value } } });

  return (
    <section aria-labelledby={`${id}-title`} className="grid min-w-0 content-start gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-title`} className={HEADING}>{t("Your assumptions")}</h3>
        <TerminalButton size="sm" onClick={reset} disabled={!edited}>{t("Reset")}</TerminalButton>
      </div>
      <p className="ot-type-ui text-[11px] leading-snug text-terminal-muted">{t(MODEL_TEXT[model])}</p>

      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <td className="w-[34%]" />
            {CASE_KEYS.map((key) => (
              <th key={key} scope="col" className={`${TABLE_HEAD} text-right`}>{t(CASE_LABELS[key])}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CASE_FIELDS[model].map((field) => (
            <tr key={field}>
              <th scope="row" className="py-1 pr-2 text-left ot-type-ui text-[11px] font-normal leading-tight text-terminal-text">{label(field)}</th>
              {CASE_KEYS.map((key) => {
                const text = draft.cases[key][field] ?? "";
                return (
                  <td key={key} className="p-1">
                    <TerminalInput
                      size="sm"
                      inputMode="decimal"
                      autoComplete="off"
                      className="text-right tabular-nums"
                      aria-label={`${t(CASE_LABELS[key])}: ${label(field)}`}
                      invalid={parseField(field, text) === null}
                      aria-invalid={parseField(field, text) === null || undefined}
                      aria-describedby={`${id}-status`}
                      value={text}
                      onChange={(event) => setCase(key, field, event.target.value)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grid grid-cols-2 gap-3 border-t border-terminal-border pt-3">
        {(Object.keys(SHARED_LABELS) as SharedField[]).map((field) => (
          <label key={field} className="grid gap-1 ot-type-ui text-[11px] text-terminal-text">
            {t(SHARED_LABELS[field])}
            <TerminalInput
              size="sm"
              inputMode="decimal"
              autoComplete="off"
              className="text-right tabular-nums"
              invalid={parsePercent(draft[field]) === null}
              aria-invalid={parsePercent(draft[field]) === null || undefined}
              aria-describedby={`${id}-status`}
              value={draft[field]}
              onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
            />
          </label>
        ))}
      </div>

      <div id={`${id}-status`} className="min-h-8">
        {status === "error" ? (
          <div role="alert" className={`${NOTICE} flex flex-wrap items-center justify-between gap-2 border-terminal-neg text-terminal-text`}>
            <span className="min-w-0 break-words">{t("Not recalculated: {reason}", { reason })}</span>
            <TerminalButton size="sm" onClick={retry}>{t("Retry")}</TerminalButton>
          </div>
        ) : (
          <p role="status" className="ot-type-ui text-[11px] text-terminal-muted">
            {status === "pending"
              ? t("Recalculating…")
              : status === "incomplete"
                ? t("Enter a number in every field to recalculate. The last result stays on screen.")
                : t("Weights are scaled to add up to 100%.")}
          </p>
        )}
      </div>
    </section>
  );
}
