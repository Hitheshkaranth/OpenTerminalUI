import React from "react";
import axios, { AxiosError, AxiosHeaders } from "axios";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { extractApiErrorMessage, formatValidationItem } from "../api/base";
import { parseTickerUniverse } from "../api/portfolioOptimizer";
import { DenseTable, type DenseTableColumn } from "../components/terminal/DenseTable";
import { zh } from "../i18n/locales/zh";
import { validateOrderTicket } from "../pages/OmsCompliance";
import { validateBondInputs } from "../pages/fixed-income/BondAnalyticsCalculator";
import { validateGreeksInputs } from "../pages/fixed-income/OptionGreeksCalculator";
import { formatEquityTick } from "../pages/AlgorithmFrameworkLab";
import { calculatePositionSizing } from "../pages/PositionSizerPage";
import { marketForListing, sortItems, timelineTimestampMs } from "../pages/IntelligenceTimelinePage";
import { validateBlendDraft } from "../pages/PortfolioLabBlends";
import { normalizePortfolioResponse, portfolioBenchmarkFor } from "../pages/Portfolio";
import { quickPicksForMarket } from "../utils/constants";

function axios422(detail: unknown): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("Request failed with status code 422", "ERR_BAD_REQUEST", { headers }, null, {
    status: 422,
    statusText: "Unprocessable Entity",
    headers: {},
    config: { headers },
    data: { detail },
  });
}

describe("QA fix 3: readable validation errors", () => {
  it("formats pydantic 422 items as 'Field: message', never raw JSON", () => {
    const err = axios422([
      { type: "greater_than", loc: ["body", "quantity"], msg: "Input should be greater than 0", input: 0, ctx: { gt: 0 } },
      { type: "float_type", loc: ["body", "years_to_maturity"], msg: "Input should be a valid number", input: null },
    ]);
    expect(axios.isAxiosError(err)).toBe(true);
    const text = extractApiErrorMessage(err, "fallback");
    expect(text).toBe("Quantity: Input should be greater than 0; Years to maturity: Input should be a valid number");
    expect(text).not.toContain("{");
  });

  it("drops the 'Value error,' prefix and list indices", () => {
    expect(formatValidationItem({ loc: ["body", "tickers", 0], msg: "Value error, bad ticker" })).toBe("Tickers: bad ticker");
    expect(formatValidationItem({ loc: ["body"], msg: "Field required" })).toBe("Field required");
  });

  it("validates the OMS ticket before sending", () => {
    expect(validateOrderTicket("RELIANCE", "")).toBe("Enter a quantity");
    expect(validateOrderTicket("RELIANCE", "0")).toBe("Quantity must be greater than 0");
    expect(validateOrderTicket("RELIANCE", "-5")).toBe("Quantity must be greater than 0");
    expect(validateOrderTicket(" ", "5")).toBe("Enter a symbol");
    expect(validateOrderTicket("RELIANCE", "10")).toBeNull();
  });

  it("validates bond and greeks inputs", () => {
    const bond = { couponRate: "5", yearsToMaturity: "10", frequency: "2", faceValue: "1000", solveMode: "price" as const, ytmInput: "6", priceInput: "" };
    expect(validateBondInputs(bond)).toBeNull();
    expect(validateBondInputs({ ...bond, yearsToMaturity: "" })).toBe("Years to maturity must be greater than 0");
    expect(validateBondInputs({ ...bond, yearsToMaturity: "-5" })).toBe("Years to maturity must be greater than 0");
    const og = { spot: "100", strike: "100", expiry: "1", rate: "5", vol: "20", div: "0" };
    expect(validateGreeksInputs(og)).toBeNull();
    expect(validateGreeksInputs({ ...og, vol: "-20" })).toBe("Volatility must be greater than 0");
    expect(validateGreeksInputs({ ...og, expiry: "0" })).toBe("Time to expiry must be greater than 0");
  });

  it("parses ticker universes", () => {
    expect(parseTickerUniverse(" reliance, TCS\ninfy,,TCS ")).toEqual(["RELIANCE", "TCS", "INFY"]);
    expect(parseTickerUniverse("")).toEqual([]);
  });
});

describe("QA fix 3: calculations", () => {
  const base = {
    accountSize: 1_000_000, riskMode: "percent" as const, riskValue: 1, entryPrice: 2_500, stopLossPrice: 2_450,
    targetPrice: null, atrValue: null, method: "kelly" as const, winRatePct: 55, avgWin: 100, avgLoss: 50,
    atrMultiplier: 2, targetVolPct: 15, stockAnnualVolPct: 25,
  };

  it("Kelly sizes the position value and never exceeds the account", () => {
    const out = calculatePositionSizing(base);
    expect(out.kellyFullPct).toBeCloseTo(32.5, 6);
    expect(out.positionSizePct).toBeCloseTo(32.5, 6);
    expect(out.shares).toBeCloseTo(130, 6);
    const extreme = calculatePositionSizing({ ...base, winRatePct: 99, avgWin: 1000, avgLoss: 1 });
    expect(extreme.positionSizePct).toBeLessThanOrEqual(100);
  });

  it("a stop above entry gives an error and no R:R", () => {
    const out = calculatePositionSizing({ ...base, method: "fixed_fractional", targetPrice: 2_700, stopLossPrice: 2_600 });
    expect(out.errors).toContain("Stop loss must be below entry for long positions.");
    expect(out.shares).toBe(0);
    expect(out.riskRewardRatio).toBeNull();
  });

  it("sorts date-only and full ISO timestamps together, newest first", () => {
    expect(timelineTimestampMs("2026-12-20T10:30:00Z")).toBe(Date.parse("2026-12-20T10:30:00Z"));
    expect(timelineTimestampMs("2026-12-20")).toBe(Date.parse("2026-12-20T00:00:00Z"));
    expect(timelineTimestampMs("garbage")).toBe(0);
    const sorted = sortItems([
      { id: "old", kind: "earnings", title: "a", timestamp: "2026-11-01" },
      { id: "news", kind: "news", title: "b", timestamp: "2026-12-24T09:00:00+00:00" },
      { id: "mid", kind: "event", title: "c", timestamp: "2026-12-01" },
    ] as never);
    expect(sorted.map((row) => row.id)).toEqual(["news", "mid", "old"]);
  });

  it("picks the desk from the ticker's own listing", () => {
    expect(marketForListing({ ticker: "RELIANCE", name: "", exchange: "NSE", country_code: "IN" }, "US")).toBe("IN");
    expect(marketForListing({ ticker: "AAPL", name: "", exchange: "NASDAQ", country_code: "US" }, "IN")).toBe("US");
    expect(marketForListing(undefined, "US")).toBe("US");
  });

  it("formats equity-curve ticks as month and year", () => {
    const fmt = (d: Date, o?: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-US", o);
    expect(formatEquityTick("2024-03-31", fmt)).toBe("Mar 2024");
    expect(formatEquityTick("2024-04-30", fmt)).not.toBe(formatEquityTick("2024-03-31", fmt));
  });

  it("validates a blend before saving", () => {
    expect(validateBlendDraft("QA", [])).toBe("Add at least one strategy");
    expect(validateBlendDraft(" ", [{ weight: 1, params_json: "{}" }])).toBe("Enter a blend name");
    expect(validateBlendDraft("QA", [{ weight: 0, params_json: "{}" }])).toBe("At least one strategy needs a weight above 0");
    expect(validateBlendDraft("QA", [{ weight: 1, params_json: "{bad" }])).toBe("Invalid JSON in params");
    expect(validateBlendDraft("QA", [{ weight: 1, params_json: "{}" }])).toBeNull();
  });
});

describe("QA fix 3: portfolio", () => {
  it("treats a holding with no price as unavailable and keeps it out of P&L", () => {
    const out = normalizePortfolioResponse({
      items: [
        { id: 1, ticker: "AAPL", quantity: 2, avg_buy_price: 150, buy_date: "2025-01-01", current_price: 200, current_value: 400, pnl: 100, currency: "USD" },
        { id: 2, ticker: "QA-TEST", quantity: 3, avg_buy_price: 100, buy_date: "2025-01-01", current_price: 0, current_value: 0, pnl: -300, currency: "USD" },
      ],
      summary: { total_cost: 600, total_value: 400, overall_pnl: -200, currency: "USD", mixed_currency: false },
    } as never);
    const qa = out.items.find((row) => row.ticker === "QA-TEST")!;
    expect(qa.current_value).toBeNull();
    expect(qa.pnl).toBeNull();
    expect(out.summary.overall_pnl).toBe(100);
    expect(out.summary.priced_cost).toBe(300);
    expect(out.summary.unpriced_count).toBe(1);
  });

  it("follows the book/market for the benchmark and quick picks", () => {
    expect(portfolioBenchmarkFor("USD", "NSE").benchmark).toBe("SP500");
    expect(portfolioBenchmarkFor(null, "NASDAQ").benchmark).toBe("SP500");
    expect(portfolioBenchmarkFor("INR", "NASDAQ").benchmark).toBe("NIFTY50");
    expect(quickPicksForMarket("NASDAQ")).toContain("AAPL");
    expect(quickPicksForMarket("NSE")).toContain("RELIANCE");
  });
});

describe("QA fix 3: dense table header", () => {
  it("shows a compact sort glyph instead of a SORT text badge", () => {
    type Row = { symbol: string };
    const columns: DenseTableColumn<Row>[] = [{ key: "symbol", title: "Insider Name", type: "text", sortable: true, getValue: (r) => r.symbol }];
    render(<DenseTable<Row> id="qa-fix3-dense" rows={[{ symbol: "A" }]} columns={columns} rowKey={(r) => r.symbol} height={200} />);
    expect(screen.queryByText("SORT")).toBeNull();
    const glyph = screen.getByTestId("dense-sort-symbol");
    expect(glyph.textContent).toBe("↕");
    fireEvent.click(screen.getByTitle("Insider Name"));
    expect(screen.getByTestId("dense-sort-symbol").textContent).toMatch(/[▲▼]/);
  });
});

describe("QA fix 3: zh coverage", () => {
  it("translates the new strings", () => {
    for (const key of [
      "Quantity must be greater than 0", "Years to maturity must be greater than 0", "Enter at least 2 tickers",
      "Minimum Risk", "Hierarchical Risk Parity", "RSI Alpha", "Add at least one strategy", "ACCESS TERMINAL",
      "RELEASE CIRCUIT BREAKER", "All saved views", "Compare failed: {error}", "Building {preset}…", "unlimited", "Custom",
    ]) {
      expect(zh[key], key).toBeTruthy();
    }
  });
});
