from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from backend.api.routes import fundamentals, valuation
from backend.screener.models import altman, compute_many, piotroski
from backend.underwriting.metrics import build_metrics
from backend.underwriting.statements import load_statements

DATES = ("2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31")
LINES = {
    "TotalRevenue": (1000, 1100, 1210, 1331),
    "CostOfRevenue": (600, 660, 726, 730),
    "GrossProfit": (400, 440, 484, 601),
    "OperatingIncome": (150, 160, 180, 200),
    "TaxRateForCalcs": (0.25, 0.25, 0.25, 0.25),
    "NetIncome": (80, 90, 100, 120),
    "OrdinarySharesNumber": (100, 100, 100, 100),
    "TotalAssets": (1900, 1950, 2000, 2000),
    "CurrentAssets": (450, 480, 500, 600),
    "CurrentLiabilities": (300, 300, 300, 300),
    "CashAndCashEquivalents": (90, 90, 90, 100),
    "AccountsReceivable": (100, 100, 100, 133.1),
    "Inventory": (70, 70, 70, 73),
    "AccountsPayable": (100, 100, 100, 146),
    "TotalLiabilitiesNetMinorityInterest": (1200, 1200, 1100, 1000),
    "StockholdersEquity": (700, 750, 900, 1000),
    "RetainedEarnings": (300, 350, 400, 500),
    "TotalDebt": (400, 400, 300, 300),
    "LongTermDebt": (300, 300, 250, 200),
    "OperatingCashFlow": (130, 140, 150, 160),
    "CapitalExpenditure": (-50, -50, -55, -60),
}
SNAPSHOT = {"current_price": 20.0, "market_cap": 2000.0, "pe": 16.0, "currency": "USD", "beta": 1.0,
            "sector": "Industrials", "industry": "Machinery"}
BANK_LINES = {k: LINES[k] for k in ("TotalRevenue", "NetIncome", "OrdinarySharesNumber", "TotalAssets", "StockholdersEquity",
                                    "TotalDebt", "CashAndCashEquivalents", "OperatingCashFlow", "CapitalExpenditure")}


def _payload(lines, currency="USD"):
    return {"yahoo_fundamentals": {f"annual{key}": {"value": [
        {"asOfDate": d, "currencyCode": currency, "reportedValue": {"raw": v}} for d, v in zip(DATES, values)]}
        for key, values in lines.items()}, "fmp_income": [], "fmp_balance": [], "fmp_cashflow": []}


@pytest.fixture
def api(monkeypatch):
    def call(path, *, financials=None, snapshot=None, body=None, snapshots=None, peers=()):
        class Fmp:
            async def get_peers(self, symbol):
                return list(peers)

        class Fetcher:
            fmp = Fmp()

            async def fetch_10yr_financials(self, symbol):
                return _payload(LINES) if financials is None else financials

        async def fake_snapshot(symbol):
            return (snapshots or {}).get(symbol, SNAPSHOT if snapshot is None else snapshot)

        async def fake_fetcher():
            return Fetcher()

        for module in (fundamentals, valuation):
            monkeypatch.setattr(module, "fetch_stock_snapshot_coalesced", fake_snapshot)
            monkeypatch.setattr(module, "get_unified_fetcher", fake_fetcher)
        app = FastAPI()
        app.include_router(fundamentals.router)
        app.include_router(valuation.router)
        client = TestClient(app)
        response = client.get(path) if body is None else client.post(path, json=body)
        assert response.status_code == 200, response.text
        return response.json()
    return call


def _without(*names):
    return _payload({k: v for k, v in LINES.items() if k not in names})


# --- scores ------------------------------------------------------------------

def test_scores_full_data(api):
    out = api("/stocks/acme/scores")
    assert (out["ticker"], out["currency"], out["fiscal_end"], out["source"], out["financial"]) == (
        "ACME", "USD", "2025-12-31", "yahoo", False)
    assert (out["piotroski_f_score"], out["piotroski_evaluated"], out["piotroski_total"]) == (9, 9, 9)
    # 1.2*300/2000 + 1.4*500/2000 + 3.3*200/2000 + 0.6*2000/1000 + 1331/2000
    assert out["altman_z_score"] == pytest.approx(2.7255)
    # EPS 1.2, book value 10 per share: sqrt(22.5 * 12)
    assert out["graham_number"] == pytest.approx(16.4317)
    # P/E 16 over 20% growth
    assert out["peg_ratio"] == pytest.approx(0.8)
    # 200 * 0.75 over the average of 1300 and 1200
    assert out["inputs"]["roic"] == pytest.approx(0.12)
    assert out["inputs"]["earnings_growth_pct"] == pytest.approx(20.0)
    assert out["magic_formula_rank"] == pytest.approx(1 / 16 + 0.12)
    assert out["dupont_analysis"] == {
        "profit_margin": pytest.approx(120 / 1331), "asset_turnover": pytest.approx(0.6655),
        "equity_multiplier": pytest.approx(2.0), "roe": pytest.approx(0.12)}
    # 36.5 days of receivables + 36.5 of inventory - 73 of payables
    assert out["cash_conversion_cycle"] == pytest.approx(0.0)
    # Capex arrives negative and is subtracted: (160 - 60) / 2000
    assert out["fcf_yield_pct"] == pytest.approx(5.0)
    assert out["cagr"]["revenue_3y_pct"] == pytest.approx(10.0)
    assert out["cagr"]["profit_3y_pct"] == pytest.approx(14.4714)
    assert out["missing"] == {}
    assert "dvm_score" not in out


def test_scores_missing_inputs_are_null_and_named(api):
    out = api("/stocks/ACME/scores", financials=_without("Inventory", "RetainedEarnings", "LongTermDebt", "TotalDebt"),
              snapshot={**SNAPSHOT, "pe": None, "market_cap": None})
    assert (out["piotroski_f_score"], out["piotroski_evaluated"]) == (8, 8)
    for field in ("altman_z_score", "cash_conversion_cycle", "peg_ratio", "magic_formula_rank", "fcf_yield_pct"):
        assert out[field] is None
    assert out["inputs"]["pe"] is None and out["inputs"]["earnings_yield"] is None and out["inputs"]["roic"] is None
    assert out["missing"]["piotroski_f_score"] == ["long term debt", "prior-year long term debt"]
    assert out["missing"]["altman_z_score"] == ["retained earnings", "market cap"]
    assert out["missing"]["cash_conversion_cycle"] == ["inventory"]
    assert out["missing"]["roic"] == ["total debt", "prior-year total debt"]
    assert out["missing"]["fcf_yield_pct"] == ["market cap"]
    assert out["graham_number"] == pytest.approx(16.4317)


@pytest.mark.parametrize("invested_capital", [None, 5000])
def test_scores_agree_with_the_underwriting_metrics(api, invested_capital):
    lines = LINES if invested_capital is None else {**LINES, "InvestedCapital": (invested_capital,) * 4}
    out = api("/stocks/ACME/scores", financials=_payload(lines))
    built = build_metrics(load_statements(_payload(lines)), market_cap=2000.0, financial=False)
    metrics = {m["key"]: m["value"] for section in built["sections"] for m in section["metrics"]}
    assert out["inputs"]["roic"] == pytest.approx(0.12)
    assert out["inputs"]["roic"] == pytest.approx(metrics["roic"])
    assert out["altman_z_score"] == pytest.approx(metrics["altman_z"], abs=1e-4)
    assert out["fcf_yield_pct"] == pytest.approx(metrics["fcf_yield"] * 100)
    assert (out["piotroski_f_score"], out["piotroski_evaluated"]) == (built["checks"]["passed"], built["checks"]["evaluated"])


def test_scores_with_no_statements(api):
    out = api("/stocks/ACME/scores", financials={}, snapshot={})
    assert (out["piotroski_f_score"], out["piotroski_evaluated"], out["fiscal_end"], out["source"]) == (None, 0, None, None)
    values = {**out["dupont_analysis"], **out["cagr"], **out["inputs"],
              **{k: out[k] for k in ("altman_z_score", "graham_number", "peg_ratio", "magic_formula_rank",
                                     "cash_conversion_cycle", "fcf_yield_pct", "piotroski_f_score")}}
    assert set(values.values()) == {None}
    assert set(out["missing"]) == set(values) and all(out["missing"].values())


def test_scores_bank(api):
    out = api("/stocks/BANK/scores", financials=_payload(BANK_LINES), snapshot={**SNAPSHOT, "industry": "Banks - Diversified"})
    assert out["financial"] is True
    assert (out["piotroski_f_score"], out["piotroski_evaluated"]) == (None, 0)
    for field in ("piotroski_f_score", "altman_z_score", "cash_conversion_cycle", "roic", "fcf_yield_pct", "magic_formula_rank"):
        assert out["missing"][field] == ["Not applicable to banks and insurers"]
    assert out["dupont_analysis"]["roe"] == pytest.approx(0.12)
    assert out["graham_number"] == pytest.approx(16.4317)


def test_scores_currency_mismatch_blocks_price_comparisons_only(api):
    out = api("/stocks/ADR/scores", financials=_payload(LINES, "INR"))
    assert out["currency"] == "INR"
    for field in ("altman_z_score", "fcf_yield_pct", "graham_number"):
        assert out[field] is None
        assert out["missing"][field] == ["The price is in USD but the statements are in INR"]
    assert out["inputs"]["roic"] == pytest.approx(0.12)


def test_scores_growth_from_a_loss_and_a_missing_year(api):
    lines = {**LINES, "NetIncome": (80, 90, -100, 120)}
    out = api("/stocks/ACME/scores", financials=_payload(lines))
    assert out["inputs"]["earnings_growth_pct"] is None and out["peg_ratio"] is None
    assert out["missing"]["peg_ratio"] == ["Prior-year net income was not positive"]

    # Four statements whose oldest is not three years back: no "3-year" growth from the wrong year.
    shifted = _payload(LINES)
    for series in shifted["yahoo_fundamentals"].values():
        series["value"][0]["asOfDate"] = "2021-12-31"
    out = api("/stocks/ACME/scores", financials=shifted)
    assert out["cagr"] == {"revenue_3y_pct": None, "profit_3y_pct": None}


# --- DCF -----------------------------------------------------------------------

def test_auto_dcf_uses_reported_cash_flow_and_shared_rates(api):
    out = api("/valuation/ACME/dcf")
    assert out["assumptions"] == {
        "base_fcf": 100, "growth_rate": pytest.approx(0.1), "discount_rate": 0.09, "terminal_growth": 0.025,
        "net_debt": 200, "years": 5}
    flows = [100 * 1.1 ** t for t in range(1, 6)]
    terminal = flows[-1] * 1.025 / 0.065
    ev = sum(f / 1.09 ** t for t, f in enumerate(flows, 1)) + terminal / 1.09 ** 5
    assert out["terminal_value"] == pytest.approx(terminal)
    assert out["enterprise_value"] == pytest.approx(ev)
    assert out["equity_value"] == pytest.approx(ev - 200)
    assert out["per_share_value"] == pytest.approx((ev - 200) / 100)
    assert (out["currency"], out["unavailable_reason"], len(out["projection"])) == ("USD", None, 5)


@pytest.mark.parametrize("oldest_revenue,expected", [(500, 0.15), (2000, 0.0)])
def test_auto_dcf_growth_is_clamped(api, oldest_revenue, expected):
    lines = {**LINES, "TotalRevenue": (oldest_revenue, 1100, 1210, 1331)}
    assert api("/valuation/ACME/dcf", financials=_payload(lines))["assumptions"]["growth_rate"] == expected


def test_auto_dcf_derives_shares_from_the_price(api):
    out = api("/valuation/ACME/dcf", financials=_without("OrdinarySharesNumber"), snapshot={**SNAPSHOT, "market_cap": 1000.0})
    assert out["per_share_value"] == pytest.approx(out["equity_value"] / 50)


@pytest.mark.parametrize("kwargs,reason", [
    ({"financials": {}}, "No annual statements"),
    ({"financials": _without("CapitalExpenditure")}, "free cash flow"),
    ({"financials": _without("TotalDebt")}, "total debt"),
    ({"financials": _without("OrdinarySharesNumber"), "snapshot": {"currency": "USD"}}, "share count"),
    ({"financials": _payload({**LINES, "CapitalExpenditure": (-50, -50, -55, -160)})}, "not positive"),
    ({"financials": _payload(LINES, "INR")}, "price is in USD but the statements are in INR"),
    ({"financials": _payload(BANK_LINES)}, "banks and insurers"),
])
def test_auto_dcf_unavailable(api, kwargs, reason):
    out = api("/valuation/ACME/dcf", **kwargs)
    assert reason in out["unavailable_reason"]
    assert out["assumptions"] is None and out["projection"] == []
    assert {out[k] for k in ("enterprise_value", "equity_value", "per_share_value", "terminal_value")} == {None}


def test_custom_dcf_does_not_invent_a_share_count(api):
    body = {"base_fcf": 100, "growth_rate": 0.0, "discount_rate": 0.1, "terminal_growth": 0.0, "net_debt": 50}
    out = api("/valuation/ACME/dcf", snapshot={}, body=body)
    assert out["enterprise_value"] == pytest.approx(1000.0)
    assert out["equity_value"] == pytest.approx(950.0)
    assert out["per_share_value"] is None and "share count" in out["unavailable_reason"]
    out = api("/valuation/ACME/dcf", body={**body, "shares_outstanding": 10})
    assert out["per_share_value"] == pytest.approx(95.0) and out["unavailable_reason"] is None


# --- relative ------------------------------------------------------------------

def test_relative_valuation_compares_with_peers_only(api):
    snapshots = {"P1": {"pe": 20.0}, "P2": {"pe": 28.0}, "LOSS": {"pe": -5.0}}
    out = api("/valuation/ACME/relative", snapshots=snapshots, peers=("P1", "P2", "LOSS"))
    assert out["blended_fair_value"] == pytest.approx(24 / 16 * 20)
    assert out["upside_pct"] == pytest.approx(50.0)
    alone = api("/valuation/ACME/relative")
    assert alone["blended_fair_value"] is None and alone["upside_pct"] is None
    assert "No peers" in alone["unavailable_reason"] and alone["current_price"] == 20.0


# --- screener models --------------------------------------------------------------

def test_screener_models_leave_absent_inputs_unscored():
    out = compute_many(["piotroski", "altman"], {"net_income": 5, "market_cap": 10})
    assert out["piotroski"] == {"value": 1, "max": 9, "evaluated": 1, "components": [1] + [None] * 8}
    assert out["altman"]["value"] is None and out["altman"]["zone"] is None
    assert out["altman"]["missing"] == ["working_capital", "total_assets", "retained_earnings", "ebit", "total_liabilities", "sales"]
    assert piotroski.compute({})["value"] is None


def test_screener_altman_full():
    out = altman.compute({"working_capital": 300, "total_assets": 2000, "retained_earnings": 500, "ebit": 200,
                          "market_cap": 2000, "total_liabilities": 1000, "sales": 1331})
    assert (out["value"], out["zone"], out["missing"]) == (pytest.approx(2.7255, abs=6e-4), "grey", [])
