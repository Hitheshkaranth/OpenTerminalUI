import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { translate, useLanguageStore, useT } from "..";
import { NAV_SECTIONS } from "../../components/layout/navConfig";
import { zh } from "../locales/zh";

function Probe() {
  const t = useT();
  return <span>{t("Settings")}</span>;
}

describe("i18n", () => {
  beforeEach(() => {
    act(() => useLanguageStore.getState().setLanguage("en"));
  });

  it("falls back to English for unknown keys and fills placeholders", () => {
    expect(translate("zh", "Some untranslated text")).toBe("Some untranslated text");
    expect(translate("en", "Search {market} symbol", { market: "NSE" })).toBe("Search NSE symbol");
    expect(translate("zh", "Search {market} symbol", { market: "NSE" })).toBe("搜索 NSE 代码");
  });

  it("re-renders components when the language changes", () => {
    render(<Probe />);
    expect(screen.getByText("Settings")).toBeInTheDocument();
    act(() => useLanguageStore.getState().setLanguage("zh"));
    expect(screen.getByText("设置")).toBeInTheDocument();
    act(() => useLanguageStore.getState().setLanguage("en"));
    expect(screen.getByText("Settings")).toBeInTheDocument();
  });

  it("persists the chosen language", () => {
    act(() => useLanguageStore.getState().setLanguage("zh"));
    expect(JSON.parse(localStorage.getItem("ot:language") || "{}").state.language).toBe("zh");
  });

  it("has a Chinese label for every navigation section and item", () => {
    const labels = NAV_SECTIONS.flatMap((section) => [section.label, ...section.items.map((item) => item.label)]);
    expect(labels.filter((label) => !(label in zh))).toEqual([]);
  });
});
