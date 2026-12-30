from __future__ import annotations

from dataclasses import replace
import json

import pytest

from backend.underwriting.metrics import build_metrics
from backend.underwriting.statements import AnnualStatement

BASE = AnnualStatement(
    fiscal_end="2025-12-31", source="yahoo", currency="USD",
    revenue=1000, cost_of_revenue=600, gross_profit=400, sga=100, depreciation=50, ebitda=250, ebit=200,
    interest_expense=20, tax_rate=0.25, net_income=140, shares=100, total_assets=1000, current_assets=400,
    current_liabilities=200, cash=120, receivables=100, net_ppe=300, total_liabilities=500, equity=500,
    retained_earnings=300, total_debt=300, long_term_debt=200, invested_capital=800, operating_cash_flow=180,
    capex=60, free_cash_flow=120, dividends=30, buybacks=60, acquisitions=5)
PRIOR = replace(
    BASE, fiscal_end="2024-12-31", revenue=800, gross_profit=280, ebit=150, net_income=90, total_assets=900,
    current_assets=300, receivables=60, net_ppe=250, equity=460, long_term_debt=225, invested_capital=700,
    cash=100, operating_cash_flow=100)


def years(*changes: dict) -> list[AnnualStatement]:
    """Consecutive December years ending 2025."""
    return [replace(BASE, fiscal_end=f"{2026 - len(changes) + i}-12-31", **c) for i, c in enumerate(changes)]


def run(rows, market_cap=2000, financial=False):
    out = build_metrics(rows, market_cap=market_cap, financial=financial)
    json.dumps(out, allow_nan=False)
    return out, {m["key"]: m for s in out["sections"] for m in s["metrics"]}


def flags(rows, **kw):
    return {f["key"]: f for f in run(rows, **kw)[0]["flags"]}


def test_contract_shape():
    out, m = run([PRIOR, BASE])
    assert set(out) == {"sections", "checks", "cash_use", "flags"}
    assert {s["key"]: [x["key"] for x in s["metrics"]] for s in out["sections"]} == {
        "returns": ["roic", "roic_ex_cash", "incremental_roic_3y", "gross_profit_to_assets", "operating_margin",
                    "capital_turnover", "roe"],
        "earnings_quality": ["fcf_conversion", "accruals_to_assets", "owner_earnings_low", "owner_earnings_high",
                             "capex_to_depreciation", "beneish_m"],
        "balance_sheet": ["net_debt_to_ebitda", "interest_cover", "altman_z", "current_ratio"],
        "capital_allocation": ["revenue_cagr_3y", "asset_growth", "share_change_3y", "payout_to_fcf", "fcf_yield"]}
    for metric in m.values():
        assert set(metric) == {"key", "label", "value", "unit", "series", "status", "missing", "formula", "source",
                               "period", "note"}
        assert (metric["source"], metric["period"]) == ("yahoo", "2025-12-31")


def test_hand_computed_values():
    _, m = run([PRIOR, BASE])
    expected = {
        "roic": 150 / 750,
        # 2025: 800 - (120 - 20); 2024: 700 - (100 - 16)
        "roic_ex_cash": 150 / ((700 + 616) / 2),
        "gross_profit_to_assets": 0.4, "operating_margin": 0.2, "capital_turnover": 1000 / 750, "roe": 140 / 480,
        "fcf_conversion": 120 / 140, "accruals_to_assets": -40 / 950, "owner_earnings_low": 130,
        "owner_earnings_high": 140, "capex_to_depreciation": 1.2, "net_debt_to_ebitda": 180 / 250,
        "interest_cover": 10, "current_ratio": 2, "asset_growth": 1 / 9, "payout_to_fcf": 0.75, "fcf_yield": 0.06,
        # 1.2*0.2 + 1.4*0.3 + 3.3*0.2 + 0.6*4 + 1.0
        "altman_z": 4.72,
    }
    for key, value in expected.items():
        assert m[key]["value"] == pytest.approx(value), key
        assert m[key]["status"] == "ok", key


def test_series_skips_years_without_history_and_keeps_undefined_years():
    _, m = run([PRIOR, BASE])
    assert [p["period"] for p in m["roic"]["series"]] == ["2025-12-31"]
    assert [p["value"] for p in m["operating_margin"]["series"]] == [150 / 800, 0.2]
    assert [p["period"] for p in m["altman_z"]["series"]] == ["2025-12-31"]
    _, m = run([replace(PRIOR, ebit=None), BASE])
    assert [p["value"] for p in m["operating_margin"]["series"]] == [None, 0.2]


def test_beneish_hand_computed():
    _, m = run([PRIOR, BASE])
    dsri = 0.1 / 0.075
    gmi = 0.35 / 0.4
    aqi = 0.3 / (1 - 550 / 900)
    sgi = 1.25
    depi = (50 / 300) / (50 / 350)
    sgai = 0.1 / 0.125
    lvgi = 0.4 / (425 / 900)
    tata = -0.04
    assert m["beneish_m"]["value"] == pytest.approx(
        -4.84 + .92 * dsri + .528 * gmi + .404 * aqi + .892 * sgi + .115 * depi - .172 * sgai + 4.679 * tata - .327 * lvgi)


def test_beneish_names_every_missing_input_and_guards_zero():
    _, m = run([replace(PRIOR, sga=None), replace(BASE, receivables=None, long_term_debt=None)])
    assert m["beneish_m"]["value"] is None and m["beneish_m"]["status"] == "missing"
    assert m["beneish_m"]["missing"] == [
        "receivables", "long term debt", "selling, general and administrative expense (2024-12-31)"]
    for field in ("receivables", "sga", "revenue", "total_assets"):
        _, m = run([replace(PRIOR, **{field: 0}), BASE])
        assert (m["beneish_m"]["value"], m["beneish_m"]["status"]) == (None, "not_applicable"), field
    _, m = run([PRIOR, replace(BASE, depreciation=0)])
    assert m["beneish_m"]["status"] == "not_applicable"


def test_missing_inputs_are_named():
    _, m = run([PRIOR, replace(BASE, tax_rate=None, interest_expense=None, retained_earnings=None)], market_cap=None)
    assert (m["roic"]["status"], m["roic"]["missing"]) == ("missing", ["tax rate"])
    assert (m["interest_cover"]["value"], m["interest_cover"]["missing"]) == (None, ["interest expense"])
    assert m["altman_z"]["missing"] == ["retained earnings", "market cap"]
    assert m["fcf_yield"]["missing"] == ["market cap"]


def test_tax_rate_is_clamped():
    assert run([PRIOR, replace(BASE, tax_rate=0.9)])[1]["roic"]["value"] == pytest.approx(200 * 0.65 / 750)
    metric = run([PRIOR, replace(BASE, tax_rate=-0.1)])[1]["roic"]
    assert metric["value"] == pytest.approx(200 / 750) and "0-35%" in metric["note"]


def test_capital_falls_back_to_equity_plus_debt():
    m = run([PRIOR, replace(BASE, invested_capital=None, equity=520)])[1]["roic"]
    assert m["value"] == pytest.approx(150 / 760)  # (700 + 820) / 2
    assert m["status"] == "partial" and "equity + debt" in m["note"]
    m = run([PRIOR, replace(BASE, invested_capital=None, total_debt=None)])[1]["roic"]
    assert m["missing"] == ["total debt"]


def test_substituted_line_makes_the_metric_partial():
    m = run([PRIOR, replace(BASE, substitutions={"revenue": "OperatingRevenue"})])[1]
    assert m["operating_margin"]["status"] == "partial" and "OperatingRevenue" in m["operating_margin"]["note"]
    assert m["interest_cover"]["status"] == "ok"


def test_incremental_roic():
    def metric(first, last):
        return run(years(first, {}, {}, last))[1]["incremental_roic_3y"]
    m = metric({"ebit": 100, "invested_capital": 500}, {"ebit": 200, "invested_capital": 800})
    assert m["value"] == pytest.approx(75 / 300)
    assert [p["period"] for p in m["series"]] == ["2025-12-31"]
    m = metric({"invested_capital": 800}, {"invested_capital": 830})
    assert m["status"] == "not_applicable" and "less than 5%" in m["note"]
    m = metric({"invested_capital": 800}, {"invested_capital": 500})
    assert m["status"] == "not_applicable" and "fell" in m["note"]


def test_three_year_metrics():
    m = run(years({"revenue": 512, "shares": 80}, {}, {}, {}))[1]
    assert m["revenue_cagr_3y"]["value"] == pytest.approx(0.25)  # 1000/512 = 1.25^3
    assert m["share_change_3y"]["value"] == pytest.approx(0.25) and m["share_change_3y"]["note"] is None
    m = run(years({"shares": 50}, {}, {}, {}))[1]
    assert m["share_change_3y"]["value"] == pytest.approx(1.0) and "split" in m["share_change_3y"]["note"]


def test_history_is_matched_on_dates_not_position():
    rows = [replace(BASE, fiscal_end=d) for d in ("2019-12-31", "2020-12-31", "2023-12-31", "2025-12-31")]
    m = run(rows)[1]
    assert m["revenue_cagr_3y"]["missing"] == ["comparable statement three years earlier"]
    assert m["roic"]["missing"] == ["comparable statement one year earlier"]
    # 52/53-week year ends still match
    assert run([replace(PRIOR, fiscal_end="2024-09-28"), replace(BASE, fiscal_end="2025-09-27")])[1]["roic"]["status"] == "ok"
    # a change of reporting currency is not comparable
    assert run([replace(PRIOR, currency="INR"), BASE])[1]["asset_growth"]["status"] == "missing"


def test_not_applicable_denominators():
    m = run([PRIOR, replace(BASE, net_income=-10, free_cash_flow=-5, ebitda=0, interest_expense=0, equity=-600)])[1]
    for key in ("fcf_conversion", "payout_to_fcf", "net_debt_to_ebitda", "interest_cover", "roe"):
        assert (m[key]["value"], m[key]["status"]) == (None, "not_applicable") and m[key]["note"], key
    m = run([PRIOR, replace(BASE, cash=700)])[1]
    assert m["net_debt_to_ebitda"]["value"] == pytest.approx(-1.6) and "net cash" in m["net_debt_to_ebitda"]["note"]
    m = run([PRIOR, replace(BASE, cash=900)])[1]
    assert m["roic_ex_cash"]["status"] == "not_applicable" and m["roic"]["status"] == "ok"


def test_payout_with_one_or_no_component():
    m = run([replace(BASE, buybacks=None)])[1]["payout_to_fcf"]
    assert (m["value"], m["status"]) == (0.25, "partial") and "share buybacks" in m["note"]
    m = run([replace(BASE, buybacks=None, dividends=None)])[1]["payout_to_fcf"]
    assert (m["value"], m["missing"]) == (None, ["dividends", "share buybacks"])


def test_piotroski():
    checks = run([PRIOR, BASE])[0]["checks"]
    status = {i["key"]: i["status"] for i in checks["items"]}
    # Every signal improves: ROA 10%->14%, LTD/assets 25%->20%, current ratio 1.5->2, margin 35%->40%, turnover .89->1
    assert (checks["passed"], checks["evaluated"], checks["total"]) == (9, 9, 9) and len(status) == 9
    checks = run([PRIOR, replace(BASE, shares=100.1, gross_profit=None, operating_cash_flow=-1)])[0]["checks"]
    items = {i["key"]: i for i in checks["items"]}
    assert (checks["passed"], checks["evaluated"]) == (5, 8)
    assert items["no_share_issuance"]["status"] == items["cash_flow_positive"]["status"] == "fail"
    assert items["gross_margin_rising"]["status"] == "not_evaluated"
    assert items["gross_margin_rising"]["missing"] == ["gross profit"]


def test_piotroski_no_debt_passes_and_single_year_skips_comparisons():
    checks = run([replace(PRIOR, long_term_debt=0), replace(BASE, long_term_debt=0)])[0]["checks"]
    assert {i["key"]: i["status"] for i in checks["items"]}["leverage_falling"] == "pass"
    checks = run([BASE])[0]["checks"]
    assert (checks["passed"], checks["evaluated"]) == (3, 3)


def test_flags_fire_with_figures():
    assert flags([BASE]) == {}
    found = flags([replace(PRIOR, total_assets=700), replace(
        BASE, operating_cash_flow=50, free_cash_flow=-40, capex=125, interest_expense=100, cash=0, total_debt=1100,
        retained_earnings=-500)], market_cap=100)
    assert {"accruals_to_assets", "fcf_conversion", "capex_to_depreciation", "interest_cover", "net_debt_to_ebitda",
            "altman_z", "asset_growth"} <= found.keys()
    assert "2.0x" in found["interest_cover"]["text"] and "4.4x" in found["net_debt_to_ebitda"]["text"]
    assert "10.6%" in found["accruals_to_assets"]["text"]  # 90 / 850
    assert found["capex_to_depreciation"]["severity"] == "info" and found["altman_z"]["section"] == "balance_sheet"


def test_share_count_flag():
    assert "share_change_3y" not in flags(years({"shares": 96}, {}, {}, {}))
    assert "11.1%" in flags(years({"shares": 90}, {}, {}, {}))["share_change_3y"]["text"]


def test_roic_flag():
    # NOPAT / 800: 3 straight falls of about a point each
    slow = flags(years({}, {"ebit": 200}, {"ebit": 192}, {"ebit": 184}, {"ebit": 176}))
    assert "three years in a row" in slow["roic"]["text"]
    # two falls only, under five points
    assert "roic" not in flags(years({}, {"ebit": 200}, {"ebit": 192}, {"ebit": 184}))
    big = flags(years({}, {"ebit": 200}, {"ebit": 120}))
    assert "18.8% (2024-12-31) to 11.2% (2025-12-31)" in big["roic"]["text"]
    assert "roic" not in flags(years({}, {"ebit": 200}, {"ebit": None}))


def test_financial_company():
    out, m = run(years({"shares": 80}, {}, {}, {"total_assets": 1500}), financial=True)
    assert out["checks"] is None
    applicable = {"roe", "revenue_cagr_3y", "asset_growth", "share_change_3y"}
    assert {k for k, v in m.items() if v["status"] != "not_applicable"} == applicable
    assert all(m[k]["value"] is not None for k in applicable)
    assert all(v["note"] and v["value"] is None and v["series"] == [] for k, v in m.items() if k not in applicable)
    assert {f["key"] for f in out["flags"]} == {"asset_growth", "share_change_3y"}


def test_empty_single_year_and_blank_statement():
    out, m = run([])
    assert out["cash_use"] == out["flags"] == [] and out["checks"]["evaluated"] == 0
    assert all(v["value"] is None and v["missing"] == ["annual statements"] for v in m.values())
    _, m = run([BASE])
    assert m["roic"]["series"] == [] and m["roic"]["missing"] == ["comparable statement one year earlier"]
    out, m = run([AnnualStatement("2025-12-31", "fmp")])
    assert all(v["value"] is None and v["status"] == "missing" and v["missing"] for v in m.values())
    assert out["flags"] == []


def test_nan_inputs_are_missing():
    m = run([PRIOR, replace(BASE, ebit=float("nan"))], market_cap=float("nan"))[1]
    assert m["operating_margin"]["missing"] == ["EBIT"] and m["fcf_yield"]["missing"] == ["market cap"]


def test_cash_use_last_three_years():
    use = run(years({}, {}, {"buybacks": None}, {}))[0]["cash_use"]
    assert [u["period"][:4] for u in use] == ["2023", "2024", "2025"]
    assert use[1] == {"period": "2024-12-31", "operating_cash_flow": 180, "capex": 60, "acquisitions": 5,
                      "dividends": 30, "buybacks": None}


def test_beneish_flag():
    # Receivables triple while sales grow 25%: the receivables index alone adds 0.92 x (0.18/0.075 - 0.1/0.075)
    rows = [PRIOR, replace(BASE, receivables=180, operating_cash_flow=100)]
    value = run(rows)[1]["beneish_m"]["value"]
    assert value == pytest.approx(run([PRIOR, BASE])[1]["beneish_m"]["value"] + 0.92 * 0.08 / 0.075 + 4.679 * 0.08)
    assert value > -1.78 and f"{value:.2f}" in flags(rows)["beneish_m"]["text"]
    assert "beneish_m" not in flags([PRIOR, replace(BASE, receivables=60, operating_cash_flow=250)])
