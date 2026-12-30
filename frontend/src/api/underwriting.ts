import { api } from "./base";
import type { Provenance } from "../types";

// All ratios and rates are fractions (0.12 = 12%). Statement series are oldest first.

export type MetricUnit = "fraction" | "multiple" | "currency" | "score";
export type MetricStatus = "ok" | "partial" | "not_applicable" | "missing";
export type SectionKey = "returns" | "earnings_quality" | "balance_sheet" | "capital_allocation";

export type UnderwritingMetric = {
  key: string;
  label: string;
  value: number | null;
  unit: MetricUnit;
  series: { period: string; value: number | null }[];
  status: MetricStatus;
  missing: string[];
  formula: string;
  source: string | null;
  period: string | null;
  note: string | null;
};
export type UnderwritingSection = { key: SectionKey; title: string; metrics: UnderwritingMetric[] };

export type CheckItem = {
  key: string;
  label: string;
  status: "pass" | "fail" | "not_evaluated";
  detail: string;
  missing: string[];
};
export type UnderwritingChecks = { passed: number; evaluated: number; total: number; items: CheckItem[] };

export type CashUse = {
  period: string;
  operating_cash_flow: number | null;
  capex: number | null;
  acquisitions: number | null;
  dividends: number | null;
  buybacks: number | null;
};
export type UnderwritingFlag = { key: string; section: SectionKey; severity: "warn" | "info"; text: string };

export type CaseKey = "bear" | "base" | "bull";
export const CASE_KEYS: CaseKey[] = ["bear", "base", "bull"];
export type ValuationModel = "fcff" | "residual_income";
export type CaseAssumptions = {
  growth: number;
  margin?: number;
  ronic?: number;
  roe?: number;
  fade_years: number;
  weight: number;
};
export type Assumptions = {
  model: ValuationModel;
  discount_rate: number;
  terminal_growth: number;
  cases: Record<CaseKey, CaseAssumptions>;
};

export type CaseValue = {
  value_per_share: number;
  equity_value: number;
  enterprise_value: number | null;
  upside: number | null;
  projection: {
    year: number;
    stage: "explicit" | "fade";
    growth: number;
    revenue: number | null;
    margin: number | null;
    nopat: number | null;
    fcf: number | null;
    roe: number | null;
    residual_income: number | null;
  }[];
};
export type Valuation = {
  model: ValuationModel;
  currency: string | null;
  price: number | null;
  shares: number;
  discount_rate: number;
  terminal_growth: number;
  cases: Record<CaseKey, CaseValue>;
  weighted_value: number;
  weighted_upside: number | null;
  range_position: "below_bear" | "inside_range" | "above_bull" | null;
  spread: number | null;
  uncertainty: "low" | "medium" | "high" | "very_high" | null;
  implied: {
    variable: "growth" | "roe";
    value: number | null;
    base: number;
    history: number | null;
    status: "solved" | "out_of_range" | "not_sensitive" | "no_price";
    text: string;
  };
  value_stack: {
    no_growth_value: number;
    growth_value: number;
    price: number | null;
    price_for_growth: number | null;
  } | null;
  notes: string[];
};

export type UnderwritingOverview = {
  symbol: string;
  price: number | null;
  price_currency: string | null;
  statement_currency: string | null;
  market_cap: number | null;
  fiscal_end: string | null;
  periods: string[];
  financial: boolean;
  sections: UnderwritingSection[];
  checks: UnderwritingChecks | null;
  cash_use: CashUse[];
  flags: UnderwritingFlag[];
  assumptions: Assumptions | null;
  valuation: Valuation | null;
  valuation_unavailable_reason: string | null;
  notes: string[];
  provenance: Provenance;
};

/** Snapshot stored with a research dossier so the case can be compared with later results. */
export type ValuationCase = {
  saved_at: string;
  price: number | null;
  price_currency: string | null;
  statement_currency: string | null;
  fiscal_end: string | null;
  variant_view: string;
  assumptions: Assumptions;
  valuation: Valuation;
};

const path = (symbol: string) => `/underwriting/${encodeURIComponent(symbol)}`;

export const fetchUnderwriting = async (symbol: string): Promise<UnderwritingOverview> =>
  (await api.get<UnderwritingOverview>(path(symbol), { timeout: 90_000 })).data;

export const valueUnderwriting = async (symbol: string, assumptions: Assumptions, signal?: AbortSignal): Promise<Valuation> =>
  (await api.post<Valuation>(`${path(symbol)}/value`, assumptions, { signal })).data;
