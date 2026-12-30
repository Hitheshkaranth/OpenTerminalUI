from __future__ import annotations

import copy
import json

import pytest

from backend.underwriting.routes import Assumptions
from backend.underwriting.scenarios import default_assumptions, value
from backend.underwriting.statements import AnnualStatement


def year(end: int, **fields) -> AnnualStatement:
    return AnnualStatement(fiscal_end=f"{end}-12-31", source="test", currency="USD", **fields)


def company(**changes) -> AnnualStatement:
    """NOPAT = 200 x (1 - 0.25) = 150; net debt 100; 10 shares."""
    return year(2025, **{**dict(revenue=1000.0, ebit=200.0, tax_rate=0.25, shares=10.0, total_debt=150.0,
                               cash=50.0, invested_capital=1000.0), **changes})


def bank(**changes) -> AnnualStatement:
    return year(2025, **{**dict(equity=1000.0, net_income=120.0, shares=10.0), **changes})


def fcff(r=0.10, terminal=0.02, **base) -> dict:
    case = {"growth": 0.05, "margin": 0.20, "ronic": 0.20, "fade_years": 10, "weight": 0.5, **base}
    return {"model": "fcff", "discount_rate": r, "terminal_growth": terminal,
            "cases": {name: dict(case) for name in ("bear", "base", "bull")}}


def equity_model(r=0.10, terminal=0.02, **base) -> dict:
    case = {"growth": 0.05, "roe": 0.12, "fade_years": 10, "weight": 0.5, **base}
    return {"model": "residual_income", "discount_rate": r, "terminal_growth": terminal,
            "cases": {name: dict(case) for name in ("bear", "base", "bull")}}


def run(assumptions, rows=None, price=None, financial=False) -> dict:
    out = value(rows or [bank() if financial else company()], assumptions, price=price, financial=financial)
    json.dumps(out, allow_nan=False)
    return out


def per_share(out, name="base") -> float:
    return out["cases"][name]["value_per_share"]


# --- FCFF ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("growth", [0.0, 0.03, 0.10, 0.25, 0.60])
def test_growth_at_the_discount_rate_adds_exactly_nothing(growth):
    out = run(fcff(growth=growth, ronic=0.10))
    assert out["cases"]["base"]["enterprise_value"] == pytest.approx(1500, rel=1e-12)  # 150 / 0.10
    assert per_share(out) == pytest.approx(140, rel=1e-12)  # (1500 - 100) / 10


def test_hand_computed_growth_value():
    # 10% growth at 20% RONIC and r = 10%, no fade. Reinvestment is half of NOPAT each year:
    # EV = -75 + 4 years x 75 (growth cancels discounting) + 150 in year 5 + 150/0.10 = 1875
    out = run(fcff(growth=0.10, ronic=0.20, fade_years=0))
    assert out["cases"]["base"]["enterprise_value"] == pytest.approx(1875)
    assert per_share(out) == pytest.approx(177.5)
    rows = out["cases"]["base"]["projection"]
    assert [r["year"] for r in rows] == [1, 2, 3, 4, 5]
    assert rows[0]["nopat"] == pytest.approx(165) and rows[0]["fcf"] == pytest.approx(82.5)
    assert rows[4]["fcf"] == rows[4]["nopat"] == pytest.approx(150 * 1.1 ** 5)
    assert rows[0]["roe"] is None and rows[0]["residual_income"] is None
    assert any("paid today" in n for n in out["notes"])


def test_hand_computed_margin_path_without_growth():
    # Margin 20% -> 10% over five years, no growth: NOPAT 135, 120, 105, 90, 75, then 75 / 0.10.
    out = run(fcff(growth=0.0, margin=0.10, fade_years=0, terminal=0.0))
    assert [r["margin"] for r in out["cases"]["base"]["projection"]] == pytest.approx([0.18, 0.16, 0.14, 0.12, 0.10])
    expected = 135 / 1.1 + 120 / 1.1 ** 2 + 105 / 1.1 ** 3 + 90 / 1.1 ** 4 + (75 + 750) / 1.1 ** 5
    assert out["cases"]["base"]["enterprise_value"] == pytest.approx(expected)


def test_fade_reaches_terminal_growth_in_the_last_year():
    rows = run(fcff(growth=0.10, fade_years=4))["cases"]["base"]["projection"]
    assert [r["growth"] for r in rows] == pytest.approx([0.10] * 5 + [0.08, 0.06, 0.04, 0.02])
    assert [r["stage"] for r in rows] == ["explicit"] * 5 + ["fade"] * 4


def test_growth_direction_depends_on_return():
    def values(ronic):
        return [per_share(run(fcff(growth=g, ronic=ronic))) for g in (0.0, 0.05, 0.10, 0.20, 0.40)]
    above, below = values(0.25), values(0.06)
    assert above == sorted(above) and above[0] < above[-1]
    assert below == sorted(below, reverse=True) and below[0] > below[-1]


def test_free_cash_flow_can_be_negative():
    # 20% growth at 10% RONIC reinvests twice NOPAT: 180 - 360.
    assert run(fcff(growth=0.20, ronic=0.10))["cases"]["base"]["projection"][0]["fcf"] == pytest.approx(-180)


def test_negative_equity_is_reported_as_is():
    out = run(fcff(growth=0.0, ronic=0.10), [company(total_debt=2050.0)], price=10.0)
    assert per_share(out) == pytest.approx(-50)
    assert out["cases"]["base"]["upside"] == pytest.approx(-6)
    assert out["spread"] is None and out["uncertainty"] is None


def test_other_claims_are_deducted():
    out = run(fcff(growth=0.0, ronic=0.10), [company(minority_interest=30.0, preferred=20.0)])
    assert per_share(out) == pytest.approx(135)


def test_missing_debt_cash_and_tax_are_noted():
    out = run(fcff(growth=0.0, ronic=0.10), [company(total_debt=None, cash=None, tax_rate=None)])
    assert per_share(out) == pytest.approx(150)
    text = " ".join(out["notes"])
    assert "Total debt is not reported" in text and "Cash is not reported" in text and "25% is assumed" in text
    text = " ".join(run(fcff())["notes"])
    assert "not reported" not in text and "assumed" not in text


def test_tax_is_the_clamped_median():
    rows = [year(2023, revenue=1.0, tax_rate=0.5), year(2024, revenue=1.0, tax_rate=0.6), company(tax_rate=0.1)]
    out = run(fcff(growth=0.0, ronic=0.10), rows)
    assert out["cases"]["base"]["enterprise_value"] == pytest.approx(200 * 0.65 / 0.10)


# --- summary fields -----------------------------------------------------------------------------

def spread_cases() -> dict:
    a = fcff(ronic=0.10, growth=0.0)
    a["cases"]["bear"].update(margin=0.10, weight=0.2)
    a["cases"]["base"]["weight"] = 0.2
    a["cases"]["bull"].update(margin=0.30, weight=0.4)
    return a


def test_weights_are_normalised_and_position_reported():
    out = run(spread_cases(), price=140.0)
    bear, base, bull = (per_share(out, n) for n in ("bear", "base", "bull"))
    assert bear < base < bull and base == pytest.approx(140)
    assert out["weighted_value"] == pytest.approx((bear + base + 2 * bull) / 4)
    assert out["weighted_upside"] == pytest.approx(out["weighted_value"] / 140 - 1)
    assert out["spread"] == pytest.approx((bull - bear) / base)
    assert out["cases"]["base"]["upside"] == pytest.approx(0)
    assert out["range_position"] == "inside_range"
    assert run(spread_cases(), price=bear * 0.9)["range_position"] == "below_bear"
    assert run(spread_cases(), price=bull * 1.1)["range_position"] == "above_bull"


@pytest.mark.parametrize("half_width,expected", [(0.2, "low"), (0.4, "medium"), (0.7, "high"), (0.9, "very_high")])
def test_uncertainty_from_spread(half_width, expected):
    # Residual income is linear in ROE; with no growth or fade, value = B x (1 + (roe - r) x annuity).
    annuity = sum(1 / 1.1 ** t for t in range(1, 6))
    a = equity_model(growth=0.0, roe=0.10, fade_years=0)
    a["cases"]["bear"]["roe"] = 0.10 - half_width / annuity
    a["cases"]["bull"]["roe"] = 0.10 + half_width / annuity
    out = run(a, financial=True)
    assert out["spread"] == pytest.approx(2 * half_width)
    assert out["uncertainty"] == expected


def test_unordered_cases_leave_out_range_measures():
    a = spread_cases()
    a["cases"]["bear"], a["cases"]["bull"] = a["cases"]["bull"], a["cases"]["bear"]
    out = run(a, price=140.0)
    assert (out["range_position"], out["spread"], out["uncertainty"]) == (None, None, None)
    assert any("ascending order" in n for n in out["notes"])


def test_no_price():
    out = run(fcff())
    assert out["price"] is None and out["weighted_upside"] is None and out["range_position"] is None
    assert out["cases"]["base"]["upside"] is None
    assert out["value_stack"]["price_for_growth"] is None
    assert (out["implied"]["status"], out["implied"]["value"]) == ("no_price", None)


def test_value_stack():
    out = run(fcff(growth=0.10, ronic=0.20, fade_years=0), price=200.0)
    assert out["value_stack"] == pytest.approx(
        {"no_growth_value": 140, "growth_value": 37.5, "price": 200, "price_for_growth": 60})
    assert run(fcff(), [company(ebit=-10.0)])["value_stack"] is None


# --- implied input ------------------------------------------------------------------------------

@pytest.mark.parametrize("ronic,growth", [(0.25, 0.12), (0.25, -0.08), (0.06, 0.15), (3.0, 0.33)])
def test_implied_growth_round_trips(ronic, growth):
    price = per_share(run(fcff(growth=growth, ronic=ronic)))
    # Start near the true rate: below r, value peaks at zero growth and two rates can share a price.
    a = fcff(growth=growth + 0.02, ronic=ronic)
    implied = run(a, price=price)["implied"]
    assert implied["status"] == "solved" and implied["value"] == pytest.approx(growth, abs=1e-6)
    a["cases"]["base"]["growth"] = implied["value"]
    assert per_share(run(a)) == pytest.approx(price, rel=1e-4)


def test_two_growth_rates_can_match_and_the_nearest_is_shown():
    price = per_share(run(fcff(growth=0.05, ronic=0.05)))
    high = run(fcff(growth=0.08, ronic=0.05), price=price)["implied"]
    low = run(fcff(growth=-0.10, ronic=0.05), price=price)["implied"]
    assert high["value"] == pytest.approx(0.05, abs=1e-6)
    assert low["value"] < 0 and "Another rate" in low["text"]


def test_implied_not_sensitive_and_out_of_range():
    flat = run(fcff(ronic=0.10), price=500.0)["implied"]
    assert (flat["status"], flat["value"]) == ("not_sensitive", None)
    far = run(fcff(ronic=0.20), price=1e7)["implied"]
    assert (far["status"], far["value"]) == ("out_of_range", None)


def test_implied_history_is_three_year_growth():
    rows = [year(2021, revenue=10.0), year(2022, revenue=1000 / 1.331), year(2023), company()]
    assert run(fcff(), rows, price=150.0)["implied"]["history"] == pytest.approx(0.10, abs=1e-4)
    shorter = [year(2024, revenue=800.0), company()]
    assert run(fcff(), shorter, price=150.0)["implied"]["history"] == pytest.approx(0.25, abs=1e-3)
    assert run(fcff(), price=150.0)["implied"]["history"] is None


# --- residual income ----------------------------------------------------------------------------

@pytest.mark.parametrize("growth", [-0.05, 0.0, 0.08])
def test_bank_earning_its_cost_of_equity_is_worth_book(growth):
    out = run(equity_model(roe=0.10, growth=growth), financial=True)
    assert per_share(out) == 100
    assert out["cases"]["base"]["enterprise_value"] is None


def test_hand_computed_residual_income():
    # Excess 20 a year for five years, then one fade year landing on r with none.
    out = run(equity_model(growth=0.0, roe=0.12, fade_years=1), price=110.0, financial=True)
    assert per_share(out) == pytest.approx(100 + 2 * sum(1 / 1.1 ** t for t in range(1, 6)))
    rows = out["cases"]["base"]["projection"]
    assert [r["residual_income"] for r in rows] == pytest.approx([20] * 5 + [0])
    assert rows[0]["revenue"] is None and rows[0]["fcf"] is None
    assert out["value_stack"]["no_growth_value"] == pytest.approx(120)  # 100 x 0.12 / 0.10


def test_implied_roe_round_trips_with_median_history():
    rows = [year(2023, equity=1000.0), year(2024, equity=1000.0, net_income=100.0), bank(net_income=140.0)]
    a = equity_model()
    implied = run(a, rows, price=130.0, financial=True)["implied"]
    assert (implied["variable"], implied["status"]) == ("roe", "solved")
    assert implied["history"] == pytest.approx(0.12)
    a["cases"]["base"]["roe"] = implied["value"]
    assert per_share(run(a, rows, financial=True)) == pytest.approx(130, rel=1e-4)


# --- rejected input -----------------------------------------------------------------------------

@pytest.mark.parametrize("field,low,high", [
    ("discount_rate", 0.03, 0.30), ("terminal_growth", -0.02, 0.08),
    ("growth", -0.5, 0.6), ("margin", -0.5, 0.8), ("ronic", 0.01, 3.0), ("roe", -0.5, 1.5),
])
def test_bounds_are_inclusive(field, low, high):
    def attempt(x):
        financial = field == "roe"
        a = equity_model() if financial else fcff()
        if field in a:
            a[field] = x
            if field == "discount_rate":
                a["terminal_growth"] = 0.0
        else:
            a["cases"]["bull"][field] = x
        return run(a, price=100.0, financial=financial)
    attempt(low), attempt(high)
    for bad in (low - 1e-6, high + 1e-6, float("nan"), float("inf"), None, "0.1"):
        with pytest.raises(ValueError):
            attempt(bad)


@pytest.mark.parametrize("change", [
    lambda a: a.update(terminal_growth=0.05, discount_rate=0.05),
    lambda a: a.update(model="ddm"),
    lambda a: a["cases"].pop("bear"),
    lambda a: a["cases"]["base"].update(fade_years=31),
    lambda a: a["cases"]["base"].update(fade_years=-1),
    lambda a: a["cases"]["base"].update(fade_years=2.5),
    lambda a: a["cases"]["base"].update(weight=-0.1),
    lambda a: a["cases"]["base"].update(roe=0.1),
    lambda a: [c.update(weight=0) for c in a["cases"].values()],
])
def test_inconsistent_input_is_rejected(change):
    a = fcff()
    change(a)
    with pytest.raises(ValueError):
        run(a)


def test_model_must_match_company_type():
    with pytest.raises(ValueError, match="Banks and insurers"):
        value([bank()], fcff(), price=None, financial=True)
    with pytest.raises(ValueError, match="only for banks"):
        value([company()], equity_model(), price=None, financial=False)


def test_missing_statement_data_and_bad_price():
    for row in (company(revenue=None), company(ebit=None), company(shares=None)):
        with pytest.raises(ValueError):
            run(fcff(), [row])
    for row in (bank(equity=None), bank(equity=-5.0), bank(shares=0.0)):
        with pytest.raises(ValueError):
            run(equity_model(), [row], financial=True)
    with pytest.raises(ValueError):
        value([], fcff(), price=None, financial=False)
    for price in (0.0, -1.0, float("nan")):
        with pytest.raises(ValueError):
            run(fcff(), price=price)


# --- defaults -----------------------------------------------------------------------------------

def history(growth=0.10, margins=(0.18, 0.22, 0.18, 0.20), capital=1000.0) -> list[AnnualStatement]:
    n = len(margins)
    out = []
    for i, m in enumerate(margins):
        revenue = 1000 * (1 + growth) ** (i - n + 1)
        out.append(year(2026 - n + i, revenue=revenue, ebit=revenue * m, tax_rate=0.25, shares=10.0,
                        total_debt=150.0, cash=50.0, invested_capital=capital))
    return out


def defaults(rows, financial=False, **kw):
    a = default_assumptions(rows, **{"currency": "USD", "beta": 1.0, **kw}, financial=financial)
    if a is not None:
        assert Assumptions(**copy.deepcopy(a)).model_dump(exclude_none=True) == a
    return a


def test_fcff_defaults():
    a = defaults(history())
    assert (a["model"], a["discount_rate"], a["terminal_growth"]) == ("fcff", 0.09, 0.025)
    bear, base, bull = (a["cases"][n] for n in ("bear", "base", "bull"))
    assert base["growth"] == pytest.approx(0.10, abs=2e-4)
    assert base["margin"] == pytest.approx(0.20) and base["ronic"] == pytest.approx(0.15)  # 150 / 1000
    assert bear["ronic"] == 0.09 and bull["ronic"] == pytest.approx(0.1875)
    assert [c["fade_years"] for c in (bear, base, bull)] == [5, 10, 15]
    assert [c["weight"] for c in (bear, base, bull)] == [0.25, 0.5, 0.25]
    assert base["growth"] - bear["growth"] == pytest.approx(0.03)  # steady growth: minimum width
    # margin width: minimum of 10% of the margin (0.02) beats the measured 0.0191
    assert bull["margin"] == pytest.approx(0.22) and bear["margin"] == pytest.approx(0.18)


@pytest.mark.parametrize("growth,expected", [(0.40, 0.15), (-0.10, 0.0)])
def test_default_growth_is_clamped(growth, expected):
    cases = defaults(history(growth=growth))["cases"]
    assert cases["base"]["growth"] == expected
    if expected == 0:
        assert cases["bear"]["growth"] < 0


def test_average_capital_and_ronic_clamps():
    rows = history()
    rows[-2] = year(2024, revenue=900.0, ebit=180.0, tax_rate=0.25, invested_capital=500.0)
    assert defaults(rows)["cases"]["base"]["ronic"] == pytest.approx(0.20)  # 150 / 750
    assert defaults(history(capital=10.0))["cases"]["base"]["ronic"] == 0.40
    assert defaults(history(capital=1e6))["cases"]["base"]["ronic"] == 0.09


@pytest.mark.parametrize("margins", [(0.2,), (0.01, 0.02), (0.1, 0.4, 0.1, 0.3), (0.7, 0.79), (1.1, 1.2)])
@pytest.mark.parametrize("growth", [-0.2, 0.0, 0.02, 0.3])
@pytest.mark.parametrize("capital", [10.0, 1000.0, 1e5])
@pytest.mark.parametrize("currency,beta", [("USD", 0.5), ("INR", 2.0)])
def test_fcff_defaults_are_ordered(margins, growth, capital, currency, beta):
    rows = history(growth, margins, capital)
    a = defaults(rows, currency=currency, beta=beta)
    out = run(a, rows, price=100.0)
    assert per_share(out, "bear") <= per_share(out) <= per_share(out, "bull")


def bank_history(roe: float, growth: float) -> list[AnnualStatement]:
    return [year(2022 + i, equity=1000 * (1 + growth) ** i, shares=10.0,
                 net_income=1000 * (1 + growth) ** (i - 1) * roe) for i in range(4)]


@pytest.mark.parametrize("roe,growth,expected_growth", [(0.15, 0.06, 0.06), (0.30, 0.25, 0.12), (0.04, 0.09, 0.04), (0.12, -0.05, 0.0)])
def test_residual_income_defaults(roe, growth, expected_growth):
    rows = bank_history(roe, growth)
    a = defaults(rows, financial=True)
    base = a["cases"]["base"]
    assert a["model"] == "residual_income"
    assert base["roe"] == pytest.approx(roe) and base["growth"] == pytest.approx(expected_growth, abs=2e-4)
    assert a["cases"]["bull"]["roe"] - base["roe"] == pytest.approx(0.02)
    out = run(a, rows, price=100.0, financial=True)
    assert per_share(out, "bear") < per_share(out) < per_share(out, "bull")


@pytest.mark.parametrize("field", ["revenue", "ebit", "shares", "invested_capital"])
@pytest.mark.parametrize("bad", [None, 0.0, -1.0])
def test_no_fcff_defaults_without_positive_inputs(field, bad):
    assert defaults([company(**{field: bad})]) is None


@pytest.mark.parametrize("field", ["equity", "net_income", "shares"])
@pytest.mark.parametrize("bad", [None, 0.0, -1.0])
def test_no_equity_defaults_without_positive_inputs(field, bad):
    assert defaults([bank(**{field: bad})], financial=True) is None


def test_no_statements_no_defaults():
    assert defaults([]) is None


def test_growth_matters_again_when_margin_changes_at_ronic_equal_to_discount_rate():
    price = per_share(run(fcff(growth=0.06, ronic=0.10, margin=0.30)))
    implied = run(fcff(growth=0.03, ronic=0.10, margin=0.30), price=price)["implied"]
    assert implied["status"] == "solved" and implied["value"] == pytest.approx(0.06, abs=1e-6)
