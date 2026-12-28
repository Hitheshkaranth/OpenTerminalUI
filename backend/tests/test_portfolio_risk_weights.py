"""Risk metrics weigh holdings by value (shares x close), not by number of shares.

Holdings are created through the API and only the price provider is faked. The expected
figures were worked out from the closes below with exact fractions, outside the code under test.
"""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.api.deps import get_db
from backend.api.routes import portfolio as portfolio_routes
from backend.auth.deps import get_current_user
from backend.services import portfolio_analytics
from backend.shared.db import Base

DAY = 86_400
START = 1_735_785_000  # 2025-01-02, a US market open

CALM = [100, 101, 100.5, 102, 101, 101.5, 100, 101]
WILD = [5000, 5150, 5075, 5300, 5140, 5220, 4985, 5135]
INDEX = [20000, 20400, 20200, 20800, 20400, 20600, 20000, 20400]
EXPECTED_BOTH = {
    "sharpe_ratio": 1.8843838288,
    "sortino_ratio": 4.2364238648,
    "max_drawdown": -0.0530063291,
    "beta": 1.3565317542,
    "alpha": -0.0629393563,
    "information_ratio": 1.5163907696,
}
EXPECTED_WILD = {
    "sharpe_ratio": 1.9096213324,
    "sortino_ratio": 4.2928744237,
    "max_drawdown": -0.0594339623,
    "beta": 1.5238946636,
    "alpha": -0.0569843833,
    "information_ratio": 1.7075040956,
}
EXPECTED_LATE = {
    "sharpe_ratio": -0.7293763888,
    "sortino_ratio": -1.0032926825,
    "max_drawdown": -0.0530063291,
    "beta": 1.0129867404,
    "alpha": -1.0105420878,
    "information_ratio": -7.1105896656,
}
EXPECTED_GAP = {
    "sharpe_ratio": 1.9980636471,
    "sortino_ratio": 3.4350641256,
    "max_drawdown": -0.0530063291,
    "beta": 1.1128727802,
    "alpha": 0.0980579805,
    "information_ratio": 0.8357334943,
}
ZEROS = dict.fromkeys(EXPECTED_BOTH, 0.0)


@pytest.fixture()
def closes(monkeypatch):
    """Closes per symbol, one per day; None is a day without a bar."""
    table: dict[str, list[float | None]] = {"CALM": CALM, "WILD": WILD, "^GSPC": INDEX}

    class _Fetcher:
        async def fetch_history(self, symbol, range_str="1y", interval="1d"):
            bars = [(START + i * DAY, c) for i, c in enumerate(table.get(symbol, [])) if c is not None]
            quote = {"close": [c for _, c in bars]}
            return {"chart": {"result": [{"timestamp": [t for t, _ in bars], "indicators": {"quote": [quote]}}]}}

    async def _fetcher():
        return _Fetcher()

    monkeypatch.setattr(portfolio_analytics, "get_unified_fetcher", _fetcher)
    return table


@pytest.fixture()
def client(closes):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def _db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app = FastAPI()
    app.include_router(portfolio_routes.router, prefix="/api")
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id="user-a", role="trader")
    yield TestClient(app)
    engine.dispose()


def _risk(client: TestClient, *lots: tuple[str, float]) -> dict[str, float]:
    """Risk metrics after importing these (ticker, quantity) lots in place of the user's holdings."""
    rows = [{"ticker": t, "quantity": q, "avg_buy_price": 1, "buy_date": "2025-01-02"} for t, q in lots]
    assert client.post("/api/portfolio/import", json={"mode": "replace", "rows": rows}).status_code == 200
    res = client.get("/api/portfolio/analytics/risk-metrics", params={"benchmark": "S&P500", "risk_free_rate": 0.05})
    assert res.status_code == 200
    return res.json()


def test_holdings_are_weighted_by_value(client):
    # 100 x 100 = 10,000 of CALM and 10 x 5,000 = 50,000 of WILD.
    # Total by day: 60000 61600 60800 63200 61500 62350 59850 61450.
    risk = _risk(client, ("CALM", 100), ("WILD", 10))
    assert risk == pytest.approx(EXPECTED_BOTH)
    assert risk["max_drawdown"] == pytest.approx(59850 / 63200 - 1)


def test_lots_of_one_share_are_added_up(client):
    whole = _risk(client, ("CALM", 100), ("WILD", 10))
    assert _risk(client, ("WILD", 9), ("CALM", 100), ("WILD", 1)) == pytest.approx(whole)


def test_share_split_changes_nothing(client, closes):
    closes["SPLIT"] = [c / 50 for c in WILD]
    whole = _risk(client, ("CALM", 100), ("WILD", 10))
    assert _risk(client, ("CALM", 100), ("SPLIT", 500)) == pytest.approx(whole)


def test_single_holding_does_not_depend_on_quantity(client):
    assert _risk(client, ("WILD", 1)) == pytest.approx(EXPECTED_WILD)
    assert _risk(client, ("WILD", 250)) == pytest.approx(EXPECTED_WILD)


def test_later_listing_joins_without_a_jump(client, closes):
    # WILD has no bar on the first three days: its arrival is not a gain, its later moves count.
    closes["WILD"] = [None, None, None, *WILD[3:]]
    risk = _risk(client, ("CALM", 100), ("WILD", 10))
    assert risk == pytest.approx(EXPECTED_LATE)


@pytest.mark.parametrize("missing", [None, 0])
def test_missing_bar_keeps_the_last_close(client, closes, missing):
    # No usable close on day five: the move from 5300 to 5220 lands on day six.
    closes["WILD"] = [*WILD[:4], missing, *WILD[5:]]
    risk = _risk(client, ("CALM", 100), ("WILD", 10))
    assert risk == pytest.approx(EXPECTED_GAP)


def test_holding_without_prices_is_left_out(client):
    alone = _risk(client, ("CALM", 100))
    assert _risk(client, ("CALM", 100), ("NOPRICE", 1000)) == pytest.approx(alone)


def test_nothing_to_measure_keeps_the_zeros(client, closes):
    closes["WORTHLESS"] = [0] * 8
    assert _risk(client) == ZEROS
    assert _risk(client, ("NOPRICE", 5)) == ZEROS
    assert _risk(client, ("WORTHLESS", 5)) == ZEROS
