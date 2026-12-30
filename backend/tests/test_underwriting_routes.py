from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.underwriting import routes, service

YEARS = ("2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31")
LINES = {
    "TotalRevenue": (700, 800, 900, 1000), "OperatingIncome": (140, 160, 180, 200), "NetIncome": (100, 115, 130, 145),
    "TaxRateForCalcs": (0.25,) * 4, "OrdinarySharesNumber": (10,) * 4, "InvestedCapital": (1000,) * 4,
    "TotalAssets": (1500,) * 4, "CurrentAssets": (500,) * 4, "StockholdersEquity": (850,) * 4,
    "TotalDebt": (150,) * 4, "CashAndCashEquivalents": (50,) * 4, "OperatingCashFlow": (150,) * 4,
}


def payload() -> dict:
    return {"yahoo_fundamentals": {f"annual{name}": {"value": [
        {"asOfDate": d, "currencyCode": "USD", "reportedValue": {"raw": v}} for d, v in zip(YEARS, values)]}
        for name, values in LINES.items()}}


@pytest.fixture
def api(monkeypatch):
    """Client factory: real service and routes over stubbed provider calls."""
    def make(financials=None, **snapshot):
        async def fake_financials(symbol):
            return payload() if financials is None else financials

        async def fake_snapshot(symbol):
            return {"current_price": 150.0, "currency": "USD", "beta": 1.0, **snapshot}

        monkeypatch.setattr(service, "_financials", fake_financials)
        monkeypatch.setattr(service, "fetch_stock_snapshot_coalesced", fake_snapshot)
        app = FastAPI()
        app.include_router(routes.router)
        return TestClient(app)
    return make


def test_get_without_statements(api):
    res = api(financials={}).get("/api/underwriting/none")
    assert res.status_code == 200
    body = res.json()
    assert body["symbol"] == "NONE" and body["periods"] == []
    assert body["assumptions"] is None and body["valuation"] is None
    assert body["valuation_unavailable_reason"]


def test_get_normal(api):
    body = api().get("/api/underwriting/abc").json()
    assert body["periods"] == list(YEARS) and body["financial"] is False
    assert body["valuation_unavailable_reason"] is None
    assert body["assumptions"]["model"] == "fcff"
    valuation = body["valuation"]
    assert valuation["price"] == 150 and valuation["currency"] == "USD"
    assert valuation["cases"]["base"]["upside"] is not None and valuation["range_position"] is not None


def test_get_currency_mismatch_makes_no_price_comparison(api):
    body = api(currency="INR").get("/api/underwriting/abc").json()
    valuation = body["valuation"]
    assert body["price"] == 150 and valuation["price"] is None
    assert valuation["weighted_upside"] is None and valuation["range_position"] is None
    assert all(c["upside"] is None for c in valuation["cases"].values())
    assert valuation["implied"]["status"] == "no_price"
    assert any("price comparisons are switched off" in n for n in body["notes"])


def test_post_accepts_get_assumptions_and_edits(api):
    client = api()
    got = client.get("/api/underwriting/abc").json()
    res = client.post("/api/underwriting/abc/value", json=got["assumptions"])
    assert res.status_code == 200 and res.json() == got["valuation"]

    edited = got["assumptions"]
    edited["discount_rate"] = 0.10
    edited["cases"]["base"].update(growth=0.07, margin=0.20, ronic=0.10)
    base = client.post("/api/underwriting/abc/value", json=edited).json()["cases"]["base"]
    assert base["value_per_share"] == pytest.approx(140)  # (150 / 0.10 - 100) / 10


def test_post_rejects_bad_input_with_one_message(api):
    client = api()
    good = client.get("/api/underwriting/abc").json()["assumptions"]
    for change in ({"discount_rate": 0.5}, {"terminal_growth": 0.08, "discount_rate": 0.05}, {"model": "residual_income"}):
        res = client.post("/api/underwriting/abc/value", json={**good, **change})
        assert res.status_code == 422 and isinstance(res.json()["detail"], str)
    assert client.post("/api/underwriting/abc/value", json={**good, "extra": 1}).status_code == 422
    res = api(financials={}).post("/api/underwriting/abc/value", json=good)
    assert res.status_code == 422 and "No annual statements" in res.json()["detail"]


def test_editing_keeps_the_price_the_overview_was_built_with(monkeypatch):
    import asyncio
    from backend.underwriting import service

    prices = iter([100.0, 250.0])

    async def snapshot(symbol):
        return {"current_price": next(prices), "currency": "USD"}

    monkeypatch.setattr(service, "fetch_stock_snapshot_coalesced", snapshot)

    async def run():
        first = await service._snapshot("KEEPQUOTE", editing=False)
        edit = await service._snapshot("KEEPQUOTE", editing=True)
        reload = await service._snapshot("KEEPQUOTE", editing=False)
        return [x["current_price"] for x in (first, edit, reload)]

    assert asyncio.run(run()) == [100.0, 100.0, 250.0]
