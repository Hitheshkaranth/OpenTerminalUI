import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { zh } from "./locales/zh";

/**
 * Lightweight UI translation.
 *
 * The English text is the lookup key: `t("Settings")` returns "设置" in Chinese
 * and "Settings" in English. A string with no entry in the dictionary falls back
 * to English, so screens can be translated incrementally without breaking.
 * Use `{name}` placeholders for values: `t("Search {market} symbol", { market })`.
 */

export type Language = "en" | "zh";

export const LANGUAGE_OPTIONS: Array<{ value: Language; label: string }> = [
  { value: "en", label: "English" },
  { value: "zh", label: "中文（简体）" },
];

const DICTIONARIES: Record<Language, Record<string, string>> = {
  en: {},
  zh,
};

function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "zh";
}

function detectBrowserLanguage(): Language {
  try {
    const preferred = typeof navigator !== "undefined" ? navigator.language || "" : "";
    return preferred.toLowerCase().startsWith("zh") ? "zh" : "en";
  } catch {
    return "en";
  }
}

type LanguageState = {
  language: Language;
  setLanguage: (language: Language) => void;
};

export const useLanguageStore = create<LanguageState>()(
  persist(
    (set) => ({
      language: detectBrowserLanguage(),
      setLanguage: (language) => set({ language: isLanguage(language) ? language : "en" }),
    }),
    {
      name: "ot:language",
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const stored = (persisted as Partial<LanguageState> | undefined)?.language;
        return { ...(current as LanguageState), language: isLanguage(stored) ? stored : (current as LanguageState).language };
      },
    },
  ),
);

export type TranslateVars = Record<string, string | number>;

/**
 * A key may carry a context after "@@" when one English word needs different
 * translations, e.g. t("Close@@ohlc") → "收盘" while t("Close") → "关闭".
 * English (and any missing key) shows the text before "@@".
 */
const CONTEXT_SEPARATOR = "@@";

export function translate(language: Language, text: string, vars?: TranslateVars): string {
  const sep = text.indexOf(CONTEXT_SEPARATOR);
  const source = sep >= 0 ? text.slice(0, sep) : text;
  const template = DICTIONARIES[language][text] ?? (sep >= 0 ? DICTIONARIES[language][source] : undefined) ?? source;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Translate outside React (reads the current language once). */
export function t(text: string, vars?: TranslateVars): string {
  return translate(useLanguageStore.getState().language, text, vars);
}

/** React hook: returns a `t` bound to the active language; re-renders on change. */
export function useT(): (text: string, vars?: TranslateVars) => string {
  const language = useLanguageStore((s) => s.language);
  return useCallback((text: string, vars?: TranslateVars) => translate(language, text, vars), [language]);
}

/** Keeps `<html lang>` in sync so fonts, screen readers and line breaking follow the UI language. */
export function useDocumentLanguage(): void {
  const language = useLanguageStore((s) => s.language);
  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);
}
