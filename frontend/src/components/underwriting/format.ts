import type { CaseKey, MetricUnit, UnderwritingMetric, UnderwritingOverview } from "../../api/underwriting";
import { formatCompactMoney, formatMoney } from "../../utils/formatters";

export type Translate = (text: string, vars?: Record<string, string | number>) => string;

export const DASH = "\u2014";
export const CASE_LABELS: Record<CaseKey, string> = { bear: "Bear@@case", base: "Base@@case", bull: "Bull@@case" };

const finite = (value: number | null | undefined): value is number => value != null && Number.isFinite(value);
const plain = (value: number, digits: number) => value.toLocaleString("en-US", { maximumFractionDigits: digits });

export function fmtPercent(value: number | null | undefined, signed = false): string {
  if (!finite(value)) return DASH;
  const text = `${plain(value * 100, 1)}%`;
  return signed && value > 0 && text !== "0%" ? `+${text}` : text.replace("-0%", "0%");
}

export function fmtPerShare(value: number | null | undefined, currency: string | null | undefined): string {
  return finite(value) ? formatMoney(value, currency) : DASH;
}

export function fmtLarge(value: number | null | undefined, currency: string | null | undefined): string {
  // "+ 0" turns a provider's -0 into 0.
  return finite(value) ? formatCompactMoney(value + 0, currency) : DASH;
}

export function fmtMetric(value: number | null | undefined, unit: MetricUnit, currency: string | null | undefined): string {
  if (!finite(value)) return DASH;
  if (unit === "fraction") return fmtPercent(value);
  if (unit === "multiple") return `${plain(value, 2)}x`;
  if (unit === "currency") return fmtLarge(value, currency);
  return plain(value, 2);
}

export const fiscalYear = (period: string) => period.slice(0, 4);

export function findMetric(data: UnderwritingOverview, key: string): UnderwritingMetric | undefined {
  for (const section of data.sections) {
    const metric = section.metrics.find((item) => item.key === key);
    if (metric) return metric;
  }
  return undefined;
}

/** Names of missing inputs; an earlier year's input carries its date, e.g. "total assets (2022-09-30)". */
export function inputNames(names: string[], t: Translate): string {
  return names
    .map((name) => {
      const dated = /^(.+) \((\d{4}-\d{2}-\d{2})\)$/.exec(name);
      return dated ? `${t(`${dated[1]}@@input`)} (${dated[2]})` : t(`${name}@@input`);
    })
    .join(", ");
}

/** Why a metric has no value, in plain words. */
export function nullReason(metric: UnderwritingMetric | undefined, t: Translate): string {
  if (metric?.missing.length) return t("Missing: {inputs}", { inputs: inputNames(metric.missing, t) });
  return metric?.note ? backendText(metric.note, t) : t("Not reported by the data provider");
}

const SUBSTITUTES = /^(Some figures use the closest available line|Closest available inputs used): (.+)\.$/;

function translateSentence(text: string, t: Translate, codes: string[]): string {
  const exact = t(text);
  if (exact !== text) return exact;
  const substitutes = SUBSTITUTES.exec(text);
  if (substitutes) {
    const list = substitutes[2].split(/[,;] (?=[^,;]+ from )/).map((item) => {
      const [name, source] = item.split(" from ");
      return source ? t("{name} from {source}", { name: t(`${name}@@input`), source: t(source) }) : item;
    });
    return t(`${substitutes[1]}: {list}.`, { list: list.join("; ") });
  }
  const pattern = new RegExp(["\\d{4}-\\d{2}-\\d{2}", ...codes.map((code) => `\\b${code}\\b`), "-?\\d+(?:,\\d{3})*(?:\\.\\d+)?"].join("|"), "g");
  const vars: Record<string, string> = {};
  let count = 0;
  const template = text.replace(pattern, (match) => {
    count += 1;
    vars[count] = match;
    return `{${count}}`;
  });
  return t(template, vars);
}

/**
 * Sentences from the API carry figures, so an exact dictionary lookup misses them.
 * Each sentence is looked up with its dates, numbers and currency codes replaced by {1}, {2}, ...
 */
export function backendText(text: string, t: Translate, currencies: (string | null | undefined)[] = []): string {
  const codes = currencies.filter((code): code is string => Boolean(code && /^[A-Z]{3}$/.test(code)));
  const exact = t(text);
  if (exact !== text) return exact;
  return text.split(/(?<=\.)\s+(?=[A-Z])/).map((sentence) => translateSentence(sentence, t, codes)).join(" ");
}
