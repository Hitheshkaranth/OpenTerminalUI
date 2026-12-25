import { useMemo } from "react";
import { zhCN } from "date-fns/locale";
import type { Locale } from "date-fns";

import { useLanguageStore, type Language } from "./index";

/**
 * Language-aware date/time formatting.
 *
 * Every helper takes the locale the call site used before translation existed
 * (`enLocale`, default `undefined` = browser default). In English that exact
 * locale is used, so English output is unchanged; in Chinese "zh-CN" is used
 * with the same options ("12月25日", "2026年12月", "12月16日 13:30").
 */

type DateInput = Date | string | number;
type EnLocale = string | string[] | undefined;

function lang(): Language {
  return useLanguageStore.getState().language;
}

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value);
}

/** "zh-CN" in Chinese, "en-US" in English. */
export function currentLocale(language: Language = lang()): "zh-CN" | "en-US" {
  return language === "zh" ? "zh-CN" : "en-US";
}

function pick(enLocale: EnLocale, language: Language): EnLocale {
  return language === "zh" ? "zh-CN" : enLocale;
}

/** Chinese renders 12-hour clocks as 24-hour ("13:30" rather than "下午01:30"). */
function zhOptions(options: Intl.DateTimeFormatOptions | undefined, language: Language) {
  if (language !== "zh" || !options) return options;
  if (options.hour === undefined && options.timeStyle === undefined) return options;
  return { hourCycle: "h23" as const, ...options, hour12: undefined };
}

/** `date.toLocaleDateString(enLocale, options)` in English. */
export function formatDate(value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale, language: Language = lang()): string {
  return toDate(value).toLocaleDateString(pick(enLocale, language), zhOptions(options, language));
}

/** `date.toLocaleTimeString(enLocale, options)` in English. */
export function formatTime(value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale, language: Language = lang()): string {
  const opts = language === "zh" && !options ? { hourCycle: "h23" as const } : zhOptions(options, language);
  return toDate(value).toLocaleTimeString(pick(enLocale, language), opts);
}

/** `date.toLocaleString(enLocale, options)` in English. */
export function formatDateTime(value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale, language: Language = lang()): string {
  const opts = language === "zh" && !options ? { hourCycle: "h23" as const } : zhOptions(options, language);
  return toDate(value).toLocaleString(pick(enLocale, language), opts);
}

/** "December 2026" / "2026年12月". */
export function formatMonthYear(value: DateInput, options: Intl.DateTimeFormatOptions = { month: "long", year: "numeric" }, enLocale: EnLocale = "en-US", language: Language = lang()): string {
  return formatDate(value, options, enLocale, language);
}

/** `new Intl.DateTimeFormat(enLocale, options)` in English. */
export function dateTimeFormat(options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale, language: Language = lang()): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(pick(enLocale, language), zhOptions(options, language));
}

/** date-fns locale: `zhCN` in Chinese, `undefined` (date-fns default, English) otherwise. */
export function dateFnsLocale(language: Language = lang()): Locale | undefined {
  return language === "zh" ? zhCN : undefined;
}

/** Spread into date-fns option objects: `{ addSuffix: true, ...dateFnsLocaleOption() }`. */
export function dateFnsLocaleOption(language: Language = lang()): { locale?: Locale } {
  return language === "zh" ? { locale: zhCN } : {};
}

/** React hook: same helpers bound to the active language; re-renders on change. */
export function useDateFormat() {
  const language = useLanguageStore((s) => s.language);
  return useMemo(
    () => ({
      language,
      locale: currentLocale(language),
      formatDate: (value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale) => formatDate(value, options, enLocale, language),
      formatTime: (value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale) => formatTime(value, options, enLocale, language),
      formatDateTime: (value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale) => formatDateTime(value, options, enLocale, language),
      formatMonthYear: (value: DateInput, options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale) => formatMonthYear(value, options, enLocale, language),
      dateTimeFormat: (options?: Intl.DateTimeFormatOptions, enLocale?: EnLocale) => dateTimeFormat(options, enLocale, language),
      dateFnsLocale: dateFnsLocale(language),
      dateFnsLocaleOption: dateFnsLocaleOption(language),
    }),
    [language],
  );
}

const MONTH_ABBR = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Localizes a month label that arrives as English text ("Feb", "February",
 * "Feb 2027", "Feb-2027"). Chinese: "2月" / "2027年2月". Anything else (and all
 * English) is returned unchanged.
 */
export function localizeMonthLabel(label: unknown, language: Language = lang()): string {
  const text = String(label ?? "");
  if (language !== "zh") return text;
  const m = /^([A-Za-z]{3})[a-z]*\.?(?:[\s-]+(\d{4}|\d{2}))?$/.exec(text.trim());
  if (!m) return text;
  const index = MONTH_ABBR.indexOf(m[1].toLowerCase());
  if (index < 0) return text;
  const month = `${index + 1}月`;
  if (!m[2]) return month;
  const year = m[2].length === 2 ? `20${m[2]}` : m[2];
  return `${year}年${month}`;
}

/**
 * lightweight-charts options: in Chinese pin the chart locale to zh-CN (axis
 * months, crosshair dates); in English add nothing so the chart keeps its default.
 */
export function chartLocalization(language: Language = lang()): { localization?: { locale: string } } {
  if (language === "zh") return { localization: { locale: "zh-CN" } };
  // English keeps the browser default (lightweight-charts' own default), but it
  // is spelled out so re-applying it after a zh -> en switch resets the axis.
  const browserLocale = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
  return { localization: { locale: browserLocale } };
}

/** Re-apply the chart locale whenever the UI language changes (charts keep their creation locale otherwise). */
export function useChartLocalization(): { localization?: { locale: string } } {
  const language = useLanguageStore((state) => state.language);
  return useMemo(() => chartLocalization(language), [language]);
}
