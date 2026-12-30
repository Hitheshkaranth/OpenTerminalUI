from __future__ import annotations

from backend.core.yahoo_client import apply_series_fallbacks
from backend.underwriting.statements import is_financial, load_statements


def series(values: dict[str, float | None], currency: str = "USD", **extra) -> dict:
    return {"timestamp": [], "value": [
        None if v is None else {"asOfDate": d, "currencyCode": currency, "reportedValue": {"raw": v}}
        for d, v in values.items()], **extra}


def load(**lines):
    return load_statements({"yahoo_fundamentals": {f"annual{k}": v for k, v in lines.items()}})


def test_yahoo_revenue_falls_back_and_is_recorded():
    data = apply_series_fallbacks({"annualTotalRevenue": {"value": []}, "annualOperatingRevenue": series({"2025-12-31": 10})})
    rows = load_statements({"yahoo_fundamentals": data})
    assert rows[0].revenue == 10
    assert rows[0].substitutions["revenue"] == "OperatingRevenue"


def test_reported_series_is_not_overwritten():
    data = apply_series_fallbacks({"annualTotalRevenue": series({"2025-12-31": 11}), "annualOperatingRevenue": series({"2025-12-31": 10})})
    assert load_statements({"yahoo_fundamentals": data})[0].revenue == 11


def test_outflows_are_positive_and_fcf_subtracts_capex():
    row = load(NetIncome=series({"2025-12-31": 5}), OperatingCashFlow=series({"2025-12-31": 100}),
               CapitalExpenditure=series({"2025-12-31": -30}), CashDividendsPaid=series({"2025-12-31": -7}))[0]
    assert (row.capex, row.dividends, row.free_cash_flow) == (30, 7, 70)


def test_retained_earnings_never_come_from_equity():
    row = load(NetIncome=series({"2025-12-31": 5}), TotalEquityGrossMinorityInterest=series({"2025-12-31": 90}))[0]
    assert row.retained_earnings is None


def test_treasury_inclusive_share_count_is_not_used():
    assert load(NetIncome=series({"2025-12-31": 5}), ShareIssued=series({"2025-12-31": 4100}))[0].shares is None


def test_years_sorted_and_gaps_stay_none():
    rows = load(NetIncome=series({"2025-12-31": 2, "2023-12-31": 1, "2024-12-31": 3}), GrossProfit=series({"2024-12-31": 8}))
    assert [r.fiscal_end[:4] for r in rows] == ["2023", "2024", "2025"]
    assert [r.gross_profit for r in rows] == [None, 8, None]


def test_fmp_rows_used_when_yahoo_is_empty():
    rows = load_statements({"yahoo_fundamentals": {}, "fmp_income": [{"date": "2025-12-31", "revenue": 9, "reportedCurrency": "USD"}],
                            "fmp_cashflow": [{"date": "2025-12-31", "operatingCashFlow": 5, "capitalExpenditure": -2}]})
    assert (rows[0].source, rows[0].revenue, rows[0].free_cash_flow, rows[0].currency) == ("fmp", 9, 3, "USD")


def test_bad_payloads():
    assert load_statements(None) == [] and load_statements({"yahoo_fundamentals": []}) == []


def test_bank_detected_by_shape_but_card_network_is_not():
    bank = load(NetIncome=series({"2025-12-31": 5}), TotalAssets=series({"2025-12-31": 500}))
    visa = load(NetIncome=series({"2025-12-31": 5}), TotalAssets=series({"2025-12-31": 500}),
                CurrentAssets=series({"2025-12-31": 50}), OperatingIncome=series({"2025-12-31": 8}))
    assert is_financial(bank)
    assert not is_financial(visa, "Financial Services", "Credit Services")


def test_invested_capital_includes_all_reported_debt():
    d = "2025-12-31"
    row = load(NetIncome=series({d: 5}), CommonStockEquity=series({d: 90}), TotalDebt=series({d: 11}), InvestedCapital=series({d: 90}))[0]
    assert row.invested_capital == 101 and "invested_capital" not in row.substitutions
    assert load(NetIncome=series({d: 5}), InvestedCapital=series({d: 90}))[0].invested_capital == 90


def test_invested_capital_includes_minority_shareholders():
    d = "2026-03-31"
    row = load(NetIncome=series({d: 5}), CommonStockEquity=series({d: 90}), MinorityInterest=series({d: 18}),
               TotalDebt=series({d: 40}))[0]
    assert row.invested_capital == 148


def test_filed_operating_income_replaces_yahoos_adjusted_figure():
    a, b = "2024-12-31", "2025-12-31"
    data = apply_series_fallbacks({
        "annualNetIncome": series({a: 5, b: 5}), "annualOperatingIncome": series({a: 14.0, b: 14.9}),
        "annualTotalOperatingIncomeAsReported": series({a: 10.0, b: 13.8}), "annualSpecialIncomeCharges": series({a: -2.3, b: -0.5}),
    })
    rows = load_statements({"yahoo_fundamentals": data})
    assert [r.ebit for r in rows] == [10.0, 13.8]
    assert all("ebit" not in r.substitutions for r in rows)


def test_filed_operating_income_is_ignored_when_a_year_is_missing():
    a, b = "2024-12-31", "2025-12-31"
    data = apply_series_fallbacks({
        "annualNetIncome": series({a: 5, b: 5}), "annualOperatingIncome": series({a: 14.0, b: 14.9}),
        "annualTotalOperatingIncomeAsReported": series({a: None, b: 13.8}),
    })
    assert [r.ebit for r in load_statements({"yahoo_fundamentals": data})] == [14.0, 14.9]


def test_large_unusual_items_left_out_of_operating_income_are_disclosed():
    a, b = "2024-12-31", "2025-12-31"
    rows = load(NetIncome=series({a: 5, b: 5}), OperatingIncome=series({a: 100, b: 100}),
                SpecialIncomeCharges=series({a: -4, b: -50}))
    assert "ebit" not in rows[0].substitutions
    assert rows[1].substitutions["ebit"] == "operating income before unusual items"
