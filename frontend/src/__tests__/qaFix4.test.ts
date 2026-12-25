import { describe, expect, it } from "vitest";

import { buildTickerCommandHints, looksLikeNaturalLanguage, parseCommand } from "../components/layout/commanding";
import { screenerMarketForUniverse } from "../api/screener";
import { chartLocalization } from "../i18n/format";
import zhQaFix4 from "../i18n/locales/zh/qa-fix-4";
import { translate } from "../i18n";

describe("qa-fix-4 command parsing", () => {
  it("routes questions to natural language instead of a fake ticker", () => {
    expect(parseCommand("is MSFT a buy right now?").kind).toBe("natural-language");
    expect(parseCommand("what is the PE of MSFT?").kind).toBe("natural-language");
    expect(looksLikeNaturalLanguage("AAPL FA")).toBe(false);
    expect(buildTickerCommandHints("what is the PE of MSFT?")).toEqual([]);
  });

  it("resolves spelled-out screen names to their function, keeps short aliases as tickers", () => {
    expect(parseCommand("settings")).toMatchObject({ kind: "function", func: "SET" });
    expect(parseCommand("SCREENER")).toMatchObject({ kind: "function", func: "EQS" });
    expect(parseCommand("COST")).toMatchObject({ kind: "ticker", ticker: "COST" });
    expect(parseCommand("AAPL")).toMatchObject({ kind: "ticker", ticker: "AAPL" });
    expect(parseCommand("RELIANCE FA INCOME")).toMatchObject({ kind: "ticker-function", ticker: "RELIANCE", func: "FA" });
  });
});

describe("qa-fix-4 helpers", () => {
  it("maps screener universes to their market", () => {
    expect(screenerMarketForUniverse("sp_500")).toBe("US");
    expect(screenerMarketForUniverse("nasdaq_100")).toBe("US");
    expect(screenerMarketForUniverse("nse_500")).toBe("IN");
  });

  it("returns an explicit chart locale for English so a zh->en switch resets the axis", () => {
    expect(chartLocalization("zh")).toEqual({ localization: { locale: "zh-CN" } });
    expect(chartLocalization("en").localization?.locale).toBeTruthy();
  });

  it("translates the new context keys without colliding with the glossary", () => {
    expect(translate("zh", "NAV@@palette")).toBe("导航");
    expect(translate("en", "NAV@@palette")).toBe("NAV");
    expect(translate("zh", "Sector@@heatmapGroup")).not.toBe(translate("zh", "Industry@@heatmapGroup"));
    expect(translate("en", "Industry@@heatmapGroup")).toBe("Industry");
    for (const key of Object.keys(zhQaFix4)) expect(translate("zh", key)).toBeTruthy();
  });
});
