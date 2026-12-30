import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/base";
import type { Assumptions, UnderwritingMetric, UnderwritingOverview, Valuation } from "../api/underwriting";
import { backendText } from "../components/underwriting/format";
import { sparkSegments } from "../components/underwriting/MetricSection";
import { scalePosition } from "../components/underwriting/RiskRewardBar";
import { parseDraft, parsePercent, toDraft } from "../components/underwriting/scenarioDraft";
import { UnderwritingTab } from "../components/underwriting/UnderwritingTab";
import { CashUseChart } from "../components/underwriting/CashUseChart";
import { translate, useLanguageStore } from "../i18n";

vi.mock("recharts", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { ResponsiveContainer: Stub, BarChart: Stub, Bar: Stub, CartesianGrid: Stub, ReferenceLine: Stub, Tooltip: Stub, XAxis: Stub, YAxis: Stub };
});

const metric = (key: string, value: number | null, patch: Partial<UnderwritingMetric> = {}): UnderwritingMetric => ({
  key, label: key, value, unit: "fraction", series: [], status: value == null ? "missing" : "ok", missing: [],
  formula: "a / b", source: "yahoo", period: "2025-09-30", note: null, ...patch,
});

const assumptions = (): Assumptions => ({
  model: "fcff", discount_rate: 0.09, terminal_growth: 0.025,
  cases: {
    bear: { growth: 0.02, margin: 0.25, ronic: 0.09, fade_years: 5, weight: 0.25 },
    base: { growth: 0.051234, margin: 0.3, ronic: 0.4, fade_years: 10, weight: 0.5 },
    bull: { growth: 0.08, margin: 0.33, ronic: 0.5, fade_years: 15, weight: 0.25 },
  },
});

const caseValue = (value: number, price: number | null) => ({
  value_per_share: value, equity_value: value * 10, enterprise_value: value * 11, upside: price == null ? null : value / price - 1, projection: [],
});

function valuation(base = 92, price: number | null = 100): Valuation {
  return {
    model: "fcff", currency: "USD", price, shares: 10, discount_rate: 0.09, terminal_growth: 0.025,
    cases: { bear: caseValue(70, price), base: caseValue(base, price), bull: caseValue(130, price) },
    weighted_value: 96, weighted_upside: price == null ? null : -0.04,
    range_position: price == null ? null : "inside_range", spread: 0.652, uncertainty: "medium",
    implied: { variable: "growth", value: price == null ? null : 0.197, base: 0.051234, history: 0.03, status: price == null ? "no_price" : "solved", text: "Implied sentence." },
    value_stack: { no_growth_value: 60, growth_value: base - 60, price, price_for_growth: price == null ? null : price - 60 },
    notes: ["Valuation note."],
  };
}

function overview(patch: Partial<UnderwritingOverview> = {}): UnderwritingOverview {
  return {
    symbol: "AAPL", price: 100, price_currency: "USD", statement_currency: "USD", market_cap: 1000, fiscal_end: "2025-09-30",
    periods: ["2022-09-30", "2023-09-30", "2024-09-30", "2025-09-30"], financial: false,
    sections: [
      { key: "returns", title: "Returns on capital", metrics: [
        metric("roic", 0.29, { label: "Return on invested capital", series: [{ period: "2023-09-30", value: 0.35 }, { period: "2024-09-30", value: null }, { period: "2025-09-30", value: 0.29 }] }),
        metric("roe", 0.15, { label: "Return on equity", series: [{ period: "2024-09-30", value: 0.12 }, { period: "2025-09-30", value: 0.15 }] }),
      ] },
      { key: "earnings_quality", title: "Cash and earnings quality", metrics: [
        metric("fcf_conversion", 0.5, { label: "Free cash flow to net income", unit: "multiple" }),
        metric("owner_earnings_low", 5e9, { label: "Owner earnings, low estimate", unit: "currency" }),
        metric("beneish_m", null, { label: "Beneish M-score", unit: "score", missing: ["receivables", "total assets (2024-09-30)"] }),
      ] },
      { key: "balance_sheet", title: "Balance sheet", metrics: [
        metric("net_debt_to_ebitda", 1.25, { label: "Net debt to EBITDA", unit: "multiple" }),
        metric("interest_cover", 12, { label: "Interest cover", unit: "multiple" }),
      ] },
      { key: "capital_allocation", title: "Capital allocation", metrics: [metric("asset_growth", 0.04, { label: "Asset growth", status: "partial" })] },
    ],
    checks: { passed: 1, evaluated: 2, total: 9, items: [
      { key: "a", label: "Check A", status: "pass", detail: "detail A", missing: [] },
      { key: "b", label: "Check B", status: "fail", detail: "detail B", missing: [] },
      { key: "c", label: "Check C", status: "not_evaluated", detail: "x", missing: ["share count"] },
    ] },
    cash_use: [{ period: "2025-09-30", operating_cash_flow: 100, capex: 10, acquisitions: null, dividends: -0, buybacks: 20 }],
    flags: [{ key: "fcf_conversion", section: "earnings_quality", severity: "warn", text: "Free cash flow was 50.0% of net income." }],
    assumptions: assumptions(), valuation: valuation(), valuation_unavailable_reason: null, notes: ["Data note."],
    provenance: { source: "yahoo", quality: "delayed", as_of: "2025-09-30", latency_ms: null, note: null },
    ...patch,
  };
}

let get: ReturnType<typeof vi.spyOn>;
let post: ReturnType<typeof vi.spyOn>;

function ui(symbol = "AAPL", client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return { client, element: (
    <QueryClientProvider client={client}>
      <MemoryRouter><UnderwritingTab symbol={symbol} market="NSE" /></MemoryRouter>
    </QueryClientProvider>
  ) };
}
async function open(data = overview()) {
  get.mockResolvedValue({ data });
  const { element } = ui();
  const view = render(element);
  await screen.findByTestId("underwriting");
  return view;
}
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const baseCell = () => within(screen.getByRole("table", { name: "Value per share by case" })).getByRole("row", { name: /^Base/ }).textContent;
const detailError = (detail: unknown, status = 422) =>
  Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status, data: { detail } } });

beforeEach(() => {
  useLanguageStore.setState({ language: "en" });
  get = vi.spyOn(api, "get") as never;
  post = vi.spyOn(api, "post") as never;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("percent conversion", () => {
  it("converts complete percent text to fractions and rejects half-typed text", () => {
    expect(parsePercent("7.2")).toBe(0.072);
    expect(parsePercent("-3")).toBe(-0.03);
    expect(parsePercent(" .5 ")).toBe(0.005);
    expect(parsePercent("0")).toBe(0);
    for (const text of ["", " ", "-", "1.", "abc", "1e2", "1,5"]) expect(parsePercent(text)).toBeNull();
  });

  it("keeps the exact default for untouched fields", () => {
    const defaults = assumptions();
    const draft = toDraft(defaults);
    expect(draft.cases.base.growth).toBe("5.12");
    expect(parseDraft(draft, defaults)).toEqual(defaults);
    draft.cases.base.margin = "";
    expect(parseDraft(draft, defaults)).toBeNull();
  });
});

describe("figures", () => {
  it("places values on one scale, with room for a price outside the range and equal values", () => {
    expect(scalePosition(-10, [-10, 10])).toBe(5);
    expect(scalePosition(0, [-10, 10])).toBe(50);
    expect(scalePosition(10, [-10, 10])).toBe(95);
    expect(scalePosition(4, [4, 4])).toBe(50);
  });

  it("breaks the history line at a missing year", () => {
    expect(sparkSegments([1, null, 2], 72, 20)).toEqual([]);
    expect(sparkSegments([1, 2, null, 3, 4], 72, 20)).toHaveLength(2);
  });

  it("translates API sentences around their figures", () => {
    const zh = (text: string, vars?: Record<string, string | number>) => translate("zh", text, vars);
    expect(backendText("Free cash flow was 50.0% of net income.", zh)).toBe("自由现金流为净利润的 50.0%。");
    expect(backendText("Bear growth must be between -50% and 60%.", zh)).toBe("悲观情景的增长率必须在 -50% 到 60% 之间。");
    expect(backendText("Statements are in TWD but the price is in USD; price comparisons are switched off.", zh, ["TWD", "USD"]))
      .toBe("报表以 TWD 计价，而股价以 USD 计价，已关闭价格比较。");
    expect(backendText("Operating cash flow 2,274,975, net income 1,697,604", zh)).toBe("经营现金流 2,274,975，净利润 1,697,604");
    const en = (text: string, vars?: Record<string, string | number>) => translate("en", text, vars);
    const sentence = "Uses the current market cap. Closest available inputs used: EBITDA from EBIT + depreciation; common equity from StockholdersEquity.";
    expect(backendText(sentence, en)).toBe(sentence);
  });
});

describe("UnderwritingTab", () => {
  it("shows the four answers, the range and notes", async () => {
    await open();
    const strip = screen.getByTestId("answer-strip");
    expect(strip).toHaveTextContent("29%");
    expect(strip).toHaveTextContent("Down 6.0 points since 2023");
    expect(strip).toHaveTextContent("0.5x");
    expect(strip).toHaveTextContent("1 flag in cash quality");
    expect(strip).toHaveTextContent("1.25x");
    expect(strip).toHaveTextContent("Interest cover 12x");
    expect(strip).toHaveTextContent("-8%");
    expect(strip).toHaveTextContent("Price is inside the bear to bull range");
    expect(baseCell()).toBe("Base$92.00-8%50%");
    // bear 70, bull 130, price 100: price sits in the middle of the 5-95 scale
    expect(screen.getByTestId("marker-price")).toHaveStyle({ left: "50%" });
    expect(screen.getByTestId("marker-bear")).toHaveStyle({ left: "5%" });
    expect(screen.getByText("19.7%")).toBeInTheDocument();
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(screen.getByText("Data note.")).toBeInTheDocument();
    expect(screen.getByText("Valuation note.")).toBeInTheDocument();
    expect(screen.getByTestId("provenance-chip")).toBeInTheDocument();
    expect(screen.getByText("Fiscal year ended 2025-09-30")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/underwriting/AAPL", expect.anything());
  });

  it("counts checks out of those evaluated and names each status", async () => {
    await open();
    const checks = screen.getByTestId("section-checks");
    expect(checks).toHaveTextContent("1 of 2 checks passed");
    expect(checks).toHaveTextContent("7 could not be evaluated");
    expect(within(checks).getByText("Passed")).toBeInTheDocument();
    expect(within(checks).getByText("Not passed")).toBeInTheDocument();
    expect(within(checks).getByText("Not evaluated")).toBeInTheDocument();
    expect(checks).toHaveTextContent("Missing: share count");
  });

  it("shows a dash and the reason for a missing metric, never zero", async () => {
    await open();
    const row = screen.getByTestId("metric-beneish_m");
    const summary = row.querySelector("summary")!;
    expect(within(summary).getByText("—")).toBeInTheDocument();
    expect(summary).toHaveTextContent("Missing: receivables, total assets (2024-09-30)");
    expect(summary).toHaveTextContent("Missing data");
    expect(row).toHaveTextContent("a / b");
    expect(row).toHaveTextContent("yahoo");
  });

  it("lists cash uses that were not reported and leaves them as dashes", () => {
    render(<CashUseChart rows={overview().cash_use} currency="USD" />);
    expect(screen.getByText("Not reported, so not drawn: 2025 (Acquisitions)")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /^Acquisitions/ })).toHaveTextContent("—");
    expect(screen.getByRole("row", { name: /^Dividends/ }).textContent).toBe("Dividends$0");
    expect(screen.getByRole("row", { name: /^Buybacks/ })).toHaveTextContent("$20");
  });

  it("loads, reports an error and retries", async () => {
    get.mockRejectedValueOnce(detailError("Provider is down", 502));
    render(ui().element);
    expect(screen.getByRole("status", { name: "Loading underwriting data" })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Provider is down");
    get.mockResolvedValue({ data: overview() });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("answer-strip")).toBeInTheDocument();
  });

  it("explains a company without statements", async () => {
    get.mockResolvedValue({ data: overview({ periods: [], sections: [], checks: null, assumptions: null, valuation: null }) });
    render(ui().element);
    expect(await screen.findByText("No annual statements for AAPL")).toBeInTheDocument();
  });

  it("keeps the evidence when no valuation is possible", async () => {
    await open(overview({ assumptions: null, valuation: null, valuation_unavailable_reason: "Operating profit is negative." }));
    expect(screen.getByText("Operating profit is negative.")).toBeInTheDocument();
    expect(screen.getByTestId("section-returns")).toBeInTheDocument();
    expect(screen.queryByText("Save as dossier case")).toBeNull();
    expect(screen.queryByText("Your assumptions")).toBeNull();
  });

  it("does not compare a price in another currency", async () => {
    await open(overview({ statement_currency: "TWD", valuation: { ...valuation(92, null), currency: "TWD" } }));
    expect(screen.getByRole("note")).toHaveTextContent("Statements are in TWD, the price is in USD.");
    expect(screen.queryByTestId("marker-price")).toBeNull();
    expect(screen.getByTestId("answer-strip")).toHaveTextContent("No comparable price");
    expect(baseCell()).toBe("BaseNT$92.00—50%");
  });

  it("uses ROE and the residual income inputs for a bank", async () => {
    const bank: Assumptions = { model: "residual_income", discount_rate: 0.1, terminal_growth: 0.03, cases: {
      bear: { growth: 0.02, roe: 0.09, fade_years: 10, weight: 0.25 }, base: { growth: 0.05, roe: 0.15, fade_years: 10, weight: 0.5 }, bull: { growth: 0.05, roe: 0.18, fade_years: 10, weight: 0.25 },
    } };
    await open(overview({ financial: true, checks: null, assumptions: bank, valuation: { ...valuation(), model: "residual_income", implied: { ...valuation().implied, variable: "roe" } } }));
    expect(screen.getByTestId("answer-strip")).toHaveTextContent("15%Return on equityUp 3.0 points since 2024");
    expect(field("Base: Return on equity, %").value).toBe("15");
    expect(screen.queryByLabelText("Base: Operating margin, %")).toBeNull();
    expect(screen.getByText("ROE the price implies")).toBeInTheDocument();
    expect(screen.getByTestId("section-checks")).toHaveTextContent("Not applicable");
  });
});

describe("scenario editing", () => {
  it("debounces, sends fractions, and keeps the old result until the new one arrives", async () => {
    await open();
    vi.useFakeTimers();
    let resolve!: (value: unknown) => void;
    post.mockReturnValue(new Promise((done) => { resolve = done; }) as never);
    type("Base: Revenue growth, % a year", "7");
    await advance(200);
    type("Base: Revenue growth, % a year", "7.2");
    await advance(399);
    expect(post).not.toHaveBeenCalled();
    await advance(1);
    expect(post).toHaveBeenCalledTimes(1);
    const expected = assumptions();
    expected.cases.base.growth = 0.072;
    expect(post.mock.calls[0].slice(0, 2)).toEqual(["/underwriting/AAPL/value", expected]);
    expect(baseCell()).toContain("$92.00");
    expect(screen.getByText("Recalculating…")).toBeInTheDocument();
    await act(async () => resolve({ data: valuation(105) }));
    expect(baseCell()).toContain("$105.00+5%");
    expect(screen.queryByText("Recalculating…")).toBeNull();
  });

  it("ignores a response that an edit has overtaken", async () => {
    await open();
    vi.useFakeTimers();
    const resolvers: ((value: unknown) => void)[] = [];
    post.mockImplementation((() => new Promise((done) => resolvers.push(done))) as never);
    type("Discount rate, %", "10");
    await advance(400);
    type("Discount rate, %", "11");
    await advance(400);
    await act(async () => resolvers[1]({ data: valuation(80) }));
    expect(baseCell()).toContain("$80.00");
    await act(async () => resolvers[0]({ data: valuation(111) }));
    expect(baseCell()).toContain("$80.00");
  });

  it("does not send empty or half-typed input", async () => {
    await open();
    vi.useFakeTimers();
    for (const text of ["", "-", "7."]) {
      type("Bear: Operating margin, %", text);
      await advance(1000);
    }
    expect(post).not.toHaveBeenCalled();
    expect(field("Bear: Operating margin, %")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/Enter a number in every field/)).toBeInTheDocument();
    expect(baseCell()).toContain("$92.00");
  });

  it("shows the 422 detail by the editor, blocks saving, and resets to the defaults", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Save as dossier case" }));
    vi.useFakeTimers();
    post.mockRejectedValue(detailError("Terminal growth must be below the discount rate."));
    type("Terminal growth, %", "8");
    expect(screen.getByRole("button", { name: "Save case" })).toBeDisabled();
    await advance(400);
    expect(screen.getByRole("alert")).toHaveTextContent("Terminal growth must be below the discount rate.");
    expect(baseCell()).toContain("$92.00");
    expect(screen.getByRole("button", { name: "Save case" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await advance(1000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field("Terminal growth, %").value).toBe("2.5");
    expect(screen.getByRole("button", { name: "Save case" })).toBeEnabled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("starts from the new company's defaults when the symbol changes", async () => {
    get.mockResolvedValue({ data: overview() });
    const { client, element } = ui();
    const view = render(element);
    await screen.findByTestId("underwriting");
    type("Discount rate, %", "15");
    get.mockResolvedValue({ data: overview({ symbol: "MSFT", assumptions: { ...assumptions(), discount_rate: 0.08 } }) });
    view.rerender(ui("MSFT", client).element);
    await waitFor(() => expect(field("Discount rate, %").value).toBe("8"));
  });
});

describe("saving a dossier case", () => {
  it("sends the displayed valuation, assumptions and kill criteria", async () => {
    await open();
    post.mockResolvedValue({ data: { id: "d 1" } } as never);
    fireEvent.click(screen.getByRole("button", { name: "Save as dossier case" }));
    fireEvent.change(field("Title"), { target: { value: "Services mix" } });
    fireEvent.change(field("Thesis: what do you see that the price does not?"), { target: { value: "Margins last longer" } });
    fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    const select = field("Metric for criterion 1");
    expect(within(select).queryByRole("option", { name: "Owner earnings, low estimate" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save case" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a number for this criterion.");
    expect(post).not.toHaveBeenCalled();

    type("Threshold for criterion 1", "18.5");
    fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    fireEvent.change(field("Metric for criterion 2"), { target: { value: "net_debt_to_ebitda" } });
    fireEvent.change(field("Comparison for criterion 2"), { target: { value: "lte" } });
    type("Threshold for criterion 2", "3");
    fireEvent.click(screen.getByRole("button", { name: "Save case" }));

    const link = await screen.findByRole("link", { name: "Open it in Research dossiers" });
    expect(link).toHaveAttribute("href", "/equity/research-dossiers?id=d%201");
    const [url, body] = post.mock.calls[0] as [string, Record<string, any>];
    expect(url).toBe("/research/dossiers");
    expect(body).toMatchObject({
      title: "Services mix", symbol: "AAPL", market: "IN", thesis: "Margins last longer", monitoring_enabled: true,
      thesis_conditions: [
        { label: "Thesis holds while Return on invested capital is at least 18.5%", metric: "roic", operator: "gte", threshold: 18.5, unit: "%", enabled: true },
        { label: "Thesis holds while Net debt to EBITDA is at most 3x", metric: "net_debt_to_ebitda", operator: "lte", threshold: 3, unit: "x", enabled: true },
      ],
    });
    const { saved_at, ...saved } = body.valuation_case;
    expect(new Date(saved_at).toISOString()).toBe(saved_at);
    expect(saved).toEqual({
      price: 100, price_currency: "USD", statement_currency: "USD", fiscal_end: "2025-09-30",
      variant_view: "Margins last longer", assumptions: assumptions(), valuation: valuation(),
    });
  });

  it("leaves monitoring off without criteria and reports a failed save", async () => {
    await open();
    post.mockRejectedValue(detailError("Portfolio is unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Save as dossier case" }));
    fireEvent.click(screen.getByRole("button", { name: "Save case" }));
    expect(await screen.findByText("The case was not saved: Portfolio is unavailable")).toBeInTheDocument();
    expect(post.mock.calls[0][1]).toMatchObject({ monitoring_enabled: false, thesis_conditions: [], title: "AAPL: underwriting case" });
  });
});
