import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ValuationCase } from "../api/underwriting";
import { SavedCase } from "../components/underwriting/SavedCase";

const inputs = { growth: 0.08, margin: 0.2, ronic: 0.25, fade_years: 10, weight: 0.25 };
const saved = {
  saved_at: "2026-01-05T10:00:00Z", price: 100, price_currency: "USD", statement_currency: "USD", fiscal_end: "2025-09-30", variant_view: "",
  assumptions: { model: "fcff", discount_rate: 0.09, terminal_growth: 0.025, cases: { bear: inputs, base: inputs, bull: inputs } },
  valuation: { cases: { base: { value_per_share: 125, upside: 0.25 } } },
} as unknown as ValuationCase;

it("shows the frozen values and a dash for a case the record lacks", () => {
  render(<SavedCase saved={saved} />);
  const base = screen.getByRole("row", { name: /Base/ });
  expect(base).toHaveTextContent("$125.00");
  expect(base).toHaveTextContent("+25%");
  expect(screen.getByRole("row", { name: /Bear/ })).toHaveTextContent("\u2014");
  expect(screen.getByText(/Discount rate 9%, terminal growth 2.5%/)).toBeInTheDocument();
});
