"""The correlation heatmap counts a ticker once and compares holdings by calendar day.

Holdings are created through the API and only the price provider is faked. Expected figures
are worked out below with the statistics module, outside the code under test.
"""
from __future__ import annotations

from datetime import datetime, timezone
from statistics import correlation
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
MIDNIGHT = 1_735_776_000  # 2025-01-02 00:00 UTC
US_OPEN = 14 * 3600 + 1800
INDIA_OPEN = 3 * 3600 + 2700

US = [100, 101, 100.5, 102, 101, 101.5, 100, 101, 103, 102, 104, 103.5, 105, 104]
INDIA = [2000, 2030, 2010, 2050, 2040, 2045, 2000, 2030, 2070, 2060, 2075, 2080, 2100, 2085]


def _returns(closes):
    return [b / a - 1 for a, b in zip(closes, closes[1:])]


@pytest.fixture()
def closes(monkeypatch):
    """Per symbol: seconds after midnight UTC of its bars, and one close per day (None: no bar)."""
    table: dict[str, tuple[int, list[float | None]]] = {"US": (US_OPEN, US), "INDIA": (INDIA_OPEN, INDIA)}

    class _Fetcher:
        async def fetch_history(self, symbol, range_str="1y", interval="1d"):
            clock, prices = table.get(symbol, (0, []))
            bars = [(MIDNIGHT + clock + i * DAY, c) for i, c in enumerate(prices) if c is not None]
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


def _correlation(client: TestClient, *tickers: str) -> dict:
    """The heatmap after importing one lot per ticker given, in place of the user's holdings."""
    rows = [{"ticker": t, "quantity": 1, "avg_buy_price": 1, "buy_date": "2025-01-02"} for t in tickers]
    assert client.post("/api/portfolio/import", json={"mode": "replace", "rows": rows}).status_code == 200
    res = client.get("/api/portfolio/analytics/correlation", params={"window": 10})
    assert res.status_code == 200
    return res.json()


def _cells(data: dict) -> dict[tuple[str, str], float]:
    return {(cell["y"], cell["x"]): cell["value"] for row in data["matrix"] for cell in row}


def test_two_lots_of_one_share_are_one_row(client):
    data = _correlation(client, "US", "INDIA", "US")
    assert data["symbols"] == ["US", "INDIA"]
    assert data == _correlation(client, "US", "INDIA")


def test_exchanges_with_other_hours_are_compared_by_day(client):
    data = _correlation(client, "US", "INDIA")
    expected = correlation(_returns(US), _returns(INDIA))
    assert expected > 0.8
    assert _cells(data) == pytest.approx(
        {("US", "US"): 1, ("US", "INDIA"): expected, ("INDIA", "US"): expected, ("INDIA", "INDIA"): 1}
    )


def test_a_market_that_opens_before_midnight_utc_keeps_its_day(client, closes):
    """Sydney's bars are stamped 23:00 UTC on the day before."""
    closes["AU.AX"] = (-3600, INDIA)
    expected = correlation(_returns(US), _returns(INDIA))
    assert _cells(_correlation(client, "US", "AU.AX"))["US", "AU.AX"] == pytest.approx(expected)


def test_opening_hours_change_nothing(client, closes):
    apart = _correlation(client, "US", "INDIA")
    closes["INDIA"] = (US_OPEN, INDIA)
    assert _correlation(client, "US", "INDIA") == apart


@pytest.mark.parametrize("missing", [None, 0])
def test_a_day_only_one_has_joins_the_next_move_of_both(client, closes, missing):
    # India is closed on day five: both then move from day four to day six.
    closes["INDIA"] = (INDIA_OPEN, [*INDIA[:4], missing, *INDIA[5:]])
    expected = correlation(_returns(US[:4] + US[5:]), _returns(INDIA[:4] + INDIA[5:]))
    assert _cells(_correlation(client, "US", "INDIA"))["US", "INDIA"] == pytest.approx(expected)


def test_a_third_holding_does_not_change_a_pair(client, closes):
    closes["NEW"] = (US_OPEN, [None] * 7 + [50, 51, 50, 52, 51, 53, 52])
    cells = _cells(_correlation(client, "US", "INDIA", "NEW"))
    assert cells["US", "INDIA"] == pytest.approx(correlation(_returns(US), _returns(INDIA)))
    assert cells["US", "NEW"] == pytest.approx(correlation(_returns(US[7:]), _returns([50, 51, 50, 52, 51, 53, 52])))


def test_rolling_values_are_by_day(client):
    rolling = _correlation(client, "US", "INDIA")["rolling"]
    # 13 returns give four windows of ten; the first ends with the eleventh close.
    days = [datetime.fromtimestamp(MIDNIGHT + i * DAY, timezone.utc).date().isoformat() for i in range(10, 14)]
    assert [(row["date"], row["pair"]) for row in rolling] == [(day, "US-INDIA") for day in days]
    us, india = _returns(US), _returns(INDIA)
    assert [row["value"] for row in rolling] == pytest.approx(
        [correlation(us[i : i + 10], india[i : i + 10]) for i in range(4)]
    )


def test_too_few_shared_days_show_no_correlation(client, closes):
    closes["NEW"] = (US_OPEN, [None] * 11 + [50, 51, 50])
    cells = _cells(_correlation(client, "US", "NEW"))
    assert cells["US", "NEW"] == 0
    assert cells["NEW", "NEW"] == 1


def test_flat_or_missing_prices(client, closes):
    closes["FLAT"] = (US_OPEN, [10] * len(US))
    data = _correlation(client, "US", "FLAT", "NOPRICE")
    assert data["symbols"] == ["US", "FLAT"]
    cells = _cells(data)
    assert cells["US", "FLAT"] == cells["FLAT", "FLAT"] == 0
    assert _correlation(client, "NOPRICE") == {"symbols": [], "matrix": [], "rolling": []}
