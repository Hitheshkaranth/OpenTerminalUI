import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSearchMutualFunds = vi.fn();
const mockRegisterGovernanceRun = vi.fn();
const mockCompareGovernanceRuns = vi.fn();
const mockPromoteGovernanceModel = vi.fn();

vi.mock("../api/client", () => ({
  searchMutualFunds: (...args: unknown[]) => mockSearchMutualFunds(...args),
  registerGovernanceRun: (...args: unknown[]) => mockRegisterGovernanceRun(...args),
  compareGovernanceRuns: (...args: unknown[]) => mockCompareGovernanceRuns(...args),
  promoteGovernanceModel: (...args: unknown[]) => mockPromoteGovernanceModel(...args),
}));

import { toCryptoMarketsParams } from "../api/crypto";
import { currencyForMarket } from "../api/marketData";
import { MutualFundSearch } from "../components/mutualFunds/MutualFundSearch";
import { DELIVERY_SERIES_INTERVALS } from "../hooks/useStocks";
import { tearSheetPath } from "../lib/openTearSheet";
import { RobustnessOutput } from "../pages/ModelLabExperimentDetail";
import { ModelGovernancePage } from "../pages/ModelGovernance";
import { defaultPaperSymbol, paperOrderStatusLabel, paperOrderTypeLabel } from "../pages/PaperTrading";
import { factorCategoryLabel } from "../pages/ResearchAutopilot";
import { truncate as truncateJournalNotes, validateJournalPayload } from "../pages/TradeJournalPage";
import zhQaFix2 from "../i18n/locales/zh/qa-fix-2";

const identity = (key: string, vars?: Record<string, string | number>) =>
  vars ? Object.entries(vars).reduce((text, [k, v]) => text.replace(`{${k}}`, String(v)), key) : key;

describe("QA fix batch 2", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends crypto market sort params in the snake_case the API reads", () => {
    expect(toCryptoMarketsParams({ limit: 10, sortBy: "change_24h", sortOrder: "asc" })).toEqual({
      limit: 10,
      sort_by: "change_24h",
      sort_order: "asc",
    });
    expect(toCryptoMarketsParams(25)).toEqual({ limit: 25 });
    expect(toCryptoMarketsParams({ sort_by: "price" })).toEqual({ sort_by: "price" });
  });

  it("derives the chart currency from the resolved market", () => {
    expect(currencyForMarket("NSE")).toBe("INR");
    expect(currencyForMarket("bse")).toBe("INR");
    expect(currencyForMarket("NASDAQ")).toBe("USD");
  });

  it("only requests delivery series for daily-or-longer bars", () => {
    expect(DELIVERY_SERIES_INTERVALS.has("1d")).toBe(true);
    expect(DELIVERY_SERIES_INTERVALS.has("1wk")).toBe(true);
    expect(DELIVERY_SERIES_INTERVALS.has("5m")).toBe(false);
    expect(DELIVERY_SERIES_INTERVALS.has("1h")).toBe(false);
  });

  it("builds tear-sheet paths under the authenticated API", () => {
    expect(tearSheetPath("model-lab", "run/1")).toBe("/api/reports/tearsheets/model-lab/run%2F1?download=false");
  });

  it("defaults paper symbols by portfolio currency and labels raw order enums", () => {
    expect(defaultPaperSymbol("INR")).toBe("NSE:RELIANCE");
    expect(defaultPaperSymbol("USD")).toBe("AAPL");
    expect(defaultPaperSymbol("EUR")).toBeNull();
    const tx = (_key: string, en: string) => en;
    expect(paperOrderStatusLabel("rejected", tx)).toBe("Rejected");
    expect(paperOrderStatusLabel("weird", tx)).toBe("weird");
    expect(paperOrderTypeLabel("limit", identity, tx)).toBe("Limit");
    expect(zhQaFix2["Rejected (order status)"]).toBeTruthy();
  });

  it("rejects a journal exit before the entry", () => {
    expect(
      validateJournalPayload({ entry_date: "2026-12-20T00:00:00Z", exit_date: "2026-12-10T00:00:00Z" }, identity),
    ).toBe("Exit date must be on or after the entry date.");
    expect(validateJournalPayload({ entry_date: "2026-12-20T00:00:00Z", exit_date: null }, identity)).toBeNull();
  });

  it("truncates journal notes without splitting emoji", () => {
    expect(truncateJournalNotes("ab😀😀😀cd😀😀ef", 4)).toBe("ab😀...");
    expect(truncateJournalNotes(`${"a".repeat(66)}😀bcdef`, 68)).toBe(`${"a".repeat(66)}😀...`);
    expect(truncateJournalNotes(`${"a".repeat(67)}😀`, 68)).toBe(`${"a".repeat(67)}😀`);
    expect(truncateJournalNotes("  hello  ", 5)).toBe("hello");
    expect(truncateJournalNotes("abcdef", 5)).toBe("abcd...");
    expect(truncateJournalNotes("abcdef", -1)).toBe("abcd...");
    expect(truncateJournalNotes("abcdef", 0)).toBe("abcde...");
    expect(truncateJournalNotes(null)).toBe("");
    expect(truncateJournalNotes("a".repeat(120))).toBe("a".repeat(120));
    expect(truncateJournalNotes("a".repeat(10000))).toBe(`${"a".repeat(119)}...`);
  });

  it("labels factor categories", () => {
    expect(factorCategoryLabel("volume-price", identity)).toBe("Volume-price");
    expect(factorCategoryLabel("custom", identity)).toBe("custom");
  });

  it("renders walk-forward folds as a table instead of JSON", () => {
    render(
      <RobustnessOutput
        t={identity}
        result={{
          kind: "walk-forward",
          train_window_days: 252,
          test_window_days: 63,
          validation: {
            folds: [{ fold: 1, in_sample_sharpe: 1.2, out_sample_sharpe: 0.4, in_sample_return: 0.1, out_sample_return: -0.02 }],
            summary: { avg_in_sample_sharpe: 1.2, avg_out_sample_sharpe: 0.4, degradation: 0.8 },
          },
        }}
      />,
    );
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByText("-2.00%")).toBeTruthy();
    expect(screen.queryByText(/"folds"/)).toBeNull();
  });

  it("says no funds were found instead of asking for more characters", async () => {
    mockSearchMutualFunds.mockResolvedValue([]);
    render(<MutualFundSearch onSelect={() => undefined} />);
    fireEvent.change(screen.getByPlaceholderText("Search scheme name or code"), { target: { value: "axis" } });
    await waitFor(() => expect(screen.getByText("No funds found.")).toBeTruthy());
    expect(screen.queryByText("Type at least 2 characters to search.")).toBeNull();
  });

  it("shows governance failures instead of an unhandled rejection", async () => {
    mockPromoteGovernanceModel.mockRejectedValue(Object.assign(new Error("Request failed with status code 404"), {
      isAxiosError: true,
      response: { status: 404, data: { detail: "Model run not found" } },
    }));
    render(<ModelGovernancePage />);
    fireEvent.click(screen.getByText("Promote To Staging"));
    expect(screen.getByRole("alert").textContent).toBe("Enter a run ID first.");
    expect(mockPromoteGovernanceModel).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText("Run ID"), { target: { value: "QA-nonexistent-run" } });
    fireEvent.click(screen.getByText("Promote To Staging"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Model run not found"));
  });
});
