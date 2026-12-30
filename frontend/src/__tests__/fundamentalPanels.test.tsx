import { act, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FundamentalMetricsPanel } from "../components/analysis/FundamentalMetricsPanel";
import { altmanZone, ScoreCard } from "../components/analysis/ScoreCard";
import { ValuationPanel } from "../components/analysis/ValuationPanel";
import { useDCF, useScores, useValuation } from "../hooks/useStocks";
import { useLanguageStore } from "../i18n";
import type { DcfResponse, FundamentalScoresResponse, RelativeValuationResponse } from "../types";

vi.mock("../hooks/useStocks", () => ({ useScores: vi.fn(), useValuation: vi.fn(), useDCF: vi.fn() }));

const query = (data: unknown) => ({ data, isLoading: false, error: null }) as never;

const FULL: FundamentalScoresResponse = {
  ticker: "AAPL",
  currency: "USD",
  fiscal_end: "2026-09-30",
  source: "yahoo",
  financial: false,
  piotroski_f_score: 8,
  piotroski_evaluated: 9,
  piotroski_total: 9,
  altman_z_score: 3.5,
  graham_number: 1234.5,
  peg_ratio: 0.75,
  magic_formula_rank: 0.6325,
  dupont_analysis: { profit_margin: 0.25, asset_turnover: 1.2, equity_multiplier: 3, roe: 0.9 },
  cash_conversion_cycle: -42.4,
  fcf_yield_pct: 3.25,
  cagr: { revenue_3y_pct: 4.5, profit_3y_pct: -6.75 },
  inputs: { pe: 30, earnings_growth_pct: 40, earnings_yield: 0.0333, roic: 0.5992 },
  missing: {},
};

const EMPTY: FundamentalScoresResponse = {
  ...FULL,
  piotroski_f_score: null,
  piotroski_evaluated: 0,
  altman_z_score: null,
  graham_number: null,
  peg_ratio: null,
  magic_formula_rank: null,
  dupont_analysis: { profit_margin: null, asset_turnover: null, equity_multiplier: null, roe: null },
  cash_conversion_cycle: null,
  fcf_yield_pct: null,
  cagr: { revenue_3y_pct: null, profit_3y_pct: null },
  missing: {
    altman_z_score: ["retained earnings", "total liabilities"],
    peg_ratio: ["earnings growth"],
    dupont_analysis: ["revenue"],
    "cagr.revenue_3y_pct": ["revenue three years ago"],
  },
};

const DCF: DcfResponse = {
  enterprise_value: 2.5e12,
  equity_value: 2.4e12,
  per_share_value: 160.5,
  terminal_value: 1.5e12,
  projection: [],
  currency: "USD",
  unavailable_reason: null,
  assumptions: { base_fcf: 1e11, growth_rate: 0.08, discount_rate: 0.09, terminal_growth: 0.025, net_debt: 5e10, years: 5 },
};

const RELATIVE: RelativeValuationResponse = {
  ticker: "AAPL",
  current_price: 200,
  methods: { PE_relative: 210.5 },
  blended_fair_value: 210.5,
  upside_pct: 5.25,
};

function scores(over: Partial<FundamentalScoresResponse> = {}) {
  vi.mocked(useScores).mockReturnValue(query({ ...FULL, ...over }));
}

/** The box holding a labelled value. */
const box = (label: string) => screen.getByText(label).parentElement as HTMLElement;

beforeEach(() => {
  act(() => useLanguageStore.getState().setLanguage("en"));
});

describe("altmanZone", () => {
  it.each([
    [1.8, "Distress"],
    [1.81, "Grey"],
    [2.99, "Grey"],
    [3, "Safe"],
  ])("%s is in the %s zone", (score, zone) => {
    expect(altmanZone(score).label).toMatch(new RegExp(`^${zone} zone`));
  });
});

describe("ScoreCard", () => {
  it("shows every value, the Altman zone in words, and no bar for price or Altman", () => {
    scores();
    render(<ScoreCard ticker="AAPL" />);

    expect(within(box("Piotroski F-Score")).getByText("8 of 9 checks")).toHaveClass("text-terminal-pos");
    expect(within(box("Altman Z-Score")).getByText("Safe zone (above 2.99)")).toBeInTheDocument();
    expect(within(box("Graham Number")).getByText("$1,234.50")).toBeInTheDocument();
    expect(within(box("Graham Number")).queryByTestId("score-bar")).toBeNull();
    expect(within(box("Altman Z-Score")).queryByTestId("score-bar")).toBeNull();
    expect(screen.getAllByTestId("score-bar")).toHaveLength(2);
    expect(screen.getByText("25.00%")).toBeInTheDocument();
    expect(screen.getByText("-42 days")).toBeInTheDocument();
  });

  it("formats the Graham number in rupees for an INR company", () => {
    scores({ currency: "INR" });
    render(<ScoreCard ticker="TCS" />);
    expect(within(box("Graham Number")).getByText("₹ 1,234.5")).toBeInTheDocument();
  });

  it("shows a dash and a visible reason for null values, with no bar or verdict colour", () => {
    vi.mocked(useScores).mockReturnValue(query(EMPTY));
    const { container } = render(<ScoreCard ticker="AAPL" />);

    const altman = within(box("Altman Z-Score"));
    expect(altman.getByText("—")).toBeInTheDocument();
    expect(altman.getByText("Unavailable: retained earnings, total liabilities")).toBeVisible();
    expect(within(box("Net Margin")).getByText("Unavailable: revenue")).toBeInTheDocument();
    expect(within(box("FCF Yield")).getByText("Not available")).toBeInTheDocument();
    expect(screen.queryByTestId("score-bar")).toBeNull();
    expect(container.innerHTML).not.toMatch(/terminal-(pos|neg|warn)/);
  });

  it("scores a partial Piotroski out of the checks that were run, without a verdict colour", () => {
    scores({ piotroski_f_score: 5, piotroski_evaluated: 6, missing: { piotroski_f_score: ["current liabilities"] } });
    render(<ScoreCard ticker="AAPL" />);

    const piotroski = within(box("Piotroski F-Score"));
    expect(piotroski.getByText("5 of 6 checks")).not.toHaveClass("text-terminal-pos");
    expect(piotroski.getByText("3 of 9 checks could not be run. Unavailable: current liabilities")).toBeInTheDocument();
  });

  it("says which measures do not apply to a bank and still shows the others", () => {
    scores({ financial: true, piotroski_f_score: null, piotroski_evaluated: 0, altman_z_score: null, fcf_yield_pct: null, cash_conversion_cycle: null });
    render(<ScoreCard ticker="JPM" />);

    for (const label of ["Piotroski F-Score", "Altman Z-Score", "FCF Yield", "Cash Conv. Cycle"]) {
      expect(within(box(label)).getByText("Does not apply to banks and insurers")).toBeInTheDocument();
    }
    expect(within(box("Graham Number")).getByText("$1,234.50")).toBeInTheDocument();
  });

  it("translates the new text", () => {
    act(() => useLanguageStore.getState().setLanguage("zh"));
    scores();
    render(<ScoreCard ticker="AAPL" />);
    expect(screen.getByText("通过 8/9 项检查")).toBeInTheDocument();
    expect(screen.getByText("安全区（高于 2.99）")).toBeInTheDocument();
  });
});

describe("FundamentalMetricsPanel", () => {
  it("shows earnings yield + ROIC as a percentage and no DVM block", () => {
    scores();
    const { container } = render(<FundamentalMetricsPanel ticker="AAPL" />);

    expect(within(box("Earnings yield + ROIC")).getByText("63.25%")).toBeInTheDocument();
    expect(within(box("Graham Number")).getByText("$1,234.50")).toBeInTheDocument();
    expect(screen.queryByText("Magic Formula Rank")).toBeNull();
    expect(container).not.toHaveTextContent("DVM");
    expect(container).toHaveTextContent("ROE: 90.00%");
    expect(container).toHaveTextContent("Profit CAGR (3Y): -6.75%");
  });

  it("gives a reason next to every missing value", () => {
    vi.mocked(useScores).mockReturnValue(query(EMPTY));
    const { container } = render(<FundamentalMetricsPanel ticker="AAPL" />);

    expect(container).toHaveTextContent("ROE: — Unavailable: revenue");
    expect(container).toHaveTextContent("Revenue CAGR (3Y): — Unavailable: revenue three years ago");
    expect(container).toHaveTextContent("FCF Yield: — Not available");
    expect(container.innerHTML).not.toMatch(/terminal-(pos|neg|warn)/);
  });

  it("says measures do not apply to a bank", () => {
    vi.mocked(useScores).mockReturnValue(query({ ...EMPTY, financial: true }));
    render(<FundamentalMetricsPanel ticker="JPM" />);
    expect(within(box("Earnings yield + ROIC")).getByText("Does not apply to banks and insurers")).toBeInTheDocument();
    expect(within(box("PEG Ratio")).getByText("Unavailable: earnings growth")).toBeInTheDocument();
  });
});

describe("ValuationPanel", () => {
  function show(dcf: Partial<DcfResponse> = {}, relative: Partial<RelativeValuationResponse> = {}) {
    vi.mocked(useDCF).mockReturnValue(query({ ...DCF, ...dcf }));
    vi.mocked(useValuation).mockReturnValue(query({ ...RELATIVE, ...relative }));
    return render(<ValuationPanel ticker="AAPL" />);
  }

  it("uses the DCF currency, lists the assumptions, and leaves relative values without a currency", () => {
    const { container } = show();

    expect(within(box("Enterprise Value")).getByText("$2.5T")).toBeInTheDocument();
    expect(within(box("Per Share")).getByText("$160.50")).toBeInTheDocument();
    expect(within(box("Discount rate")).getByText("9.00%")).toBeInTheDocument();
    expect(within(box("Terminal growth")).getByText("2.50%")).toBeInTheDocument();
    expect(within(box("Starting free cash flow")).getByText("$100B")).toBeInTheDocument();
    expect(within(box("Blended Fair Value")).getByText("210.5")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("₹");
  });

  it("uses crore for INR", () => {
    show({ currency: "INR", enterprise_value: 5e9, per_share_value: 3400 });
    expect(within(box("Enterprise Value")).getByText("₹ 500 Cr")).toBeInTheDocument();
    expect(within(box("Per Share")).getByText("₹ 3,400")).toBeInTheDocument();
  });

  it("shows the reason instead of a grid when there is no DCF", () => {
    const { container } = show({
      enterprise_value: null, equity_value: null, per_share_value: null, terminal_value: null, assumptions: null,
      unavailable_reason: "Free cash flow is negative.",
    });
    expect(container).toHaveTextContent("No DCF value for this company: Free cash flow is negative.");
    expect(screen.queryByText("Enterprise Value")).toBeNull();
    expect(screen.queryByText("Assumptions used")).toBeNull();
    expect(container).not.toHaveTextContent("—");
  });

  it("does not colour a missing upside", () => {
    const { container } = show({}, { methods: {}, blended_fair_value: null, upside_pct: null });
    expect(within(box("Upside")).getByText("Not available")).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/terminal-(pos|neg)/);
  });

  it("keeps the values it has when only the per-share figure is missing", () => {
    show({ per_share_value: null, unavailable_reason: "The share count is unknown, so there is no value per share." });
    expect(screen.getByText("The share count is unknown, so there is no value per share.")).toBeInTheDocument();
    expect(within(box("Enterprise Value")).getByText("$2.5T")).toBeInTheDocument();
    expect(within(box("Per Share")).getByText("—")).toBeInTheDocument();
  });

  it("shows the API's reason when there is no relative value", () => {
    const { container } = show({}, {
      methods: { PE_relative: null }, blended_fair_value: null, upside_pct: null,
      unavailable_reason: "No peers with a positive P/E ratio were found.",
    } as Partial<RelativeValuationResponse>);
    expect(container).toHaveTextContent("No relative value for this company: No peers with a positive P/E ratio were found.");
    expect(screen.queryByText("Upside")).toBeNull();
  });
});
