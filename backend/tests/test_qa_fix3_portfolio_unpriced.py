"""A holding without a live quote is shown as unavailable and left out of P&L."""
from __future__ import annotations

import asyncio
from datetime import date, timedelta

import pytest
from pydantic import ValidationError

from backend.api.routes import portfolio
from backend.tests.test_market_classification_integration import (
    _FAKE_USER,
    _FakeDB,
    _FakeHolding,
    _us_classification,
)


def _patch(monkeypatch, prices) -> None:
    async def _fake_snapshot(symbol: str):
        return {"current_price": prices.get(symbol), "sector": "Tech"}

    async def _fake_classify(symbol: str):
        return _us_classification(symbol)

    monkeypatch.setattr(portfolio, "fetch_stock_snapshot_coalesced", _fake_snapshot)
    monkeypatch.setattr(portfolio.market_classifier, "classify", _fake_classify)


@pytest.mark.parametrize("missing_price", [None, 0])
def test_unpriced_holding_is_excluded_from_pnl(monkeypatch, missing_price) -> None:
    _patch(monkeypatch, {"AAPL": 200.0, "QA-TEST": missing_price})
    out = asyncio.run(portfolio.get_portfolio(db=_FakeDB(holdings=[
        _FakeHolding(id=1, ticker="AAPL", quantity=2, avg_buy_price=150, buy_date="2025-01-01"),
        _FakeHolding(id=2, ticker="QA-TEST", quantity=3, avg_buy_price=100, buy_date="2025-01-01"),
    ]), current_user=_FAKE_USER))
    qa = next(r for r in out["items"] if r["ticker"] == "QA-TEST")
    assert qa["current_price"] is None and qa["current_value"] is None and qa["pnl"] is None
    s = out["summary"]
    assert s["total_cost"] == 600 and s["total_value"] == 400
    assert s["overall_pnl"] == 100  # AAPL only, not 400 - 600
    assert s["priced_cost"] == 300 and s["unpriced_count"] == 1
    assert s["totals_by_currency"]["USD"]["overall_pnl"] == 100


def test_holding_rejects_future_or_malformed_buy_date() -> None:
    future = (date.today() + timedelta(days=30)).isoformat()
    for bad in (future, "2030-13-01", "yesterday"):
        with pytest.raises(ValidationError):
            portfolio.HoldingCreate(ticker="AAPL", quantity=1, avg_buy_price=1, buy_date=bad)
    ok = portfolio.HoldingCreate(ticker="AAPL", quantity=1, avg_buy_price=1, buy_date=date.today().isoformat())
    assert ok.buy_date == date.today().isoformat()
