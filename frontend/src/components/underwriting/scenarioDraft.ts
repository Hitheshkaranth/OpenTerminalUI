import { CASE_KEYS, type Assumptions, type CaseKey, type ValuationModel } from "../../api/underwriting";

export type CaseField = "growth" | "margin" | "ronic" | "roe" | "fade_years" | "weight";
export type SharedField = "discount_rate" | "terminal_growth";
/** What is typed in the editor: percent text, except fade_years which is a whole number. */
export type ScenarioDraft = Record<SharedField, string> & { cases: Record<CaseKey, Partial<Record<CaseField, string>>> };

export const CASE_FIELDS: Record<ValuationModel, CaseField[]> = {
  fcff: ["growth", "margin", "ronic", "fade_years", "weight"],
  residual_income: ["growth", "roe", "fade_years", "weight"],
};

const PERCENT = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;

export const toPercentText = (fraction: number) => String(Number((fraction * 100).toFixed(2)));

/** Percent text to a fraction; null when empty or half typed ("-", "1."). */
export function parsePercent(text: string): number | null {
  const trimmed = text.trim();
  return PERCENT.test(trimmed) ? Number((Number(trimmed) / 100).toPrecision(12)) : null;
}

export function parseYears(text: string): number | null {
  return /^\d+$/.test(text.trim()) ? Number(text) : null;
}

const fieldText = (field: CaseField, value: number) => (field === "fade_years" ? String(value) : toPercentText(value));

export function parseField(field: CaseField, text: string): number | null {
  return field === "fade_years" ? parseYears(text) : parsePercent(text);
}

export function toDraft(assumptions: Assumptions): ScenarioDraft {
  const cases = {} as ScenarioDraft["cases"];
  for (const key of CASE_KEYS) {
    cases[key] = Object.fromEntries(
      CASE_FIELDS[assumptions.model].map((field) => [field, fieldText(field, assumptions.cases[key][field] ?? NaN)]),
    );
  }
  return {
    discount_rate: toPercentText(assumptions.discount_rate),
    terminal_growth: toPercentText(assumptions.terminal_growth),
    cases,
  };
}

/** Null while any field is incomplete. Untouched fields keep their unrounded default. */
export function parseDraft(draft: ScenarioDraft, defaults: Assumptions): Assumptions | null {
  const shown = toDraft(defaults);
  let complete = true;
  const read = (text: string, shownText: string, original: number, parsed: number | null) => {
    if (text === shownText && Number.isFinite(original)) return original;
    if (parsed === null) complete = false;
    return parsed ?? NaN;
  };
  const shared = (field: SharedField) => read(draft[field], shown[field], defaults[field], parsePercent(draft[field]));
  const cases = {} as Assumptions["cases"];
  for (const key of CASE_KEYS) {
    cases[key] = Object.fromEntries(
      CASE_FIELDS[defaults.model].map((field) => {
        const text = draft.cases[key][field] ?? "";
        return [field, read(text, shown.cases[key][field] ?? "", defaults.cases[key][field] ?? NaN, parseField(field, text))];
      }),
    ) as Assumptions["cases"][CaseKey];
  }
  const out = { model: defaults.model, discount_rate: shared("discount_rate"), terminal_growth: shared("terminal_growth"), cases };
  return complete ? out : null;
}
