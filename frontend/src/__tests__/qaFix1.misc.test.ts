import { describe, expect, it } from "vitest";
import { apiErrorDetail, apiErrorMessage } from "../utils/apiErrorDetail";
import { describeUnavailable } from "../components/terminal/AiInsightCard";
import { translate } from "../i18n";
import { resolvePresetInstrument } from "../pages/ChartWorkstationPage";
import { useStockStore } from "../store/stockStore";
import { useSettingsStore } from "../store/settingsStore";

describe("apiErrorDetail", () => {
  it("flattens FastAPI 422 arrays into a string", () => {
    const err = { response: { data: { detail: [{ loc: ["body", "name"], msg: "String should have at least 1 character", type: "x" }] } } };
    expect(apiErrorDetail(err)).toBe("name: String should have at least 1 character");
  });
  it("uses string detail and falls back otherwise", () => {
    expect(apiErrorMessage({ response: { data: { detail: "Two distinct symbols required" } } }, "fb")).toBe("Two distinct symbols required");
    expect(apiErrorMessage(new Error("Request failed with status code 400"), "fb")).toBe("fb");
  });
});

describe("describeUnavailable", () => {
  it("names the providers that were tried, translated", () => {
    const info = { subject: "AI {scope} analysis", subject_vars: { scope: "global markets" }, attempts: [{ provider: "openrouter", label: "OpenRouter", reason: "rate_limited" }] };
    expect(describeUnavailable((s, v) => translate("en", s, v), info)).toBe("AI global markets analysis is unavailable - OpenRouter rate limited. Try again in a moment.");
    expect(describeUnavailable((s, v) => translate("zh", s, v), info)).toBe("AI 全球市场分析不可用：OpenRouter 触发限流。请稍后重试。");
  });
});

describe("resolvePresetInstrument", () => {
  it("uses the global symbol and its own market for an empty pane, never AAPL", () => {
    useSettingsStore.setState({ selectedCountry: "US" } as never);
    useStockStore.setState({ ticker: "RELIANCE", exchange: null, stock: { ticker: "RELIANCE", country_code: "IN", company_name: "Reliance" } as never });
    expect(resolvePresetInstrument({ ticker: null, market: "IN", companyName: null })).toEqual({ ticker: "RELIANCE", market: "IN", companyName: "Reliance" });
    expect(resolvePresetInstrument({ ticker: "MSFT", market: "US", companyName: null }).market).toBe("US");
  });
});
