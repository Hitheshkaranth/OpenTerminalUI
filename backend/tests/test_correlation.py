from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.deps import get_db, get_unified_fetcher
from backend.api.routes import correlation as correlation_routes
from backend.api.routes import risk as risk_routes
from backend.auth.deps import get_current_user
from backend.core.trading_days import closes_by_trading_day


class _DummyUser:
    id = "test-user"
    email = "test@example.com"
    role = "trader"


class _FakeFetcher:
    async def fetch_history(self, ticker: str, range_str: str = "1y", interval: str = "1d") -> dict[str, Any]:  # noqa: ARG002
        base = {
            "RELIANCE": [100, 102, 104, 103, 105, 108, 110, 111, 113, 116],
            "TCS": [200, 203, 206, 205, 209, 214, 217, 220, 224, 229],
            "HDFCBANK": [300, 301, 299, 302, 300, 304, 303, 306, 305, 307],
            "ICICIBANK": [150, 149, 151, 152, 150, 149, 151, 153, 152, 154],
        }
        closes = base[ticker]
        timestamps = [
            int((datetime(2024, 1, 1, tzinfo=timezone.utc) + timedelta(days=index)).timestamp())
            for index in range(len(closes))
        ]
        return {
            "chart": {
                "result": [
                    {
                        "timestamp": timestamps,
                        "indicators": {
                            "quote": [
                                {
                                    "open": closes,
                                    "high": closes,
                                    "low": closes,
                                    "close": closes,
                                    "volume": [1_000_000] * len(closes),
                                }
                            ]
                        },
                    }
                ]
            }
        }


def _build_client() -> TestClient:
    app = FastAPI()
    app.include_router(correlation_routes.router)
    app.dependency_overrides[get_current_user] = lambda: _DummyUser()
    async def _override_fetcher() -> _FakeFetcher:
        return _FakeFetcher()
    app.dependency_overrides[get_unified_fetcher] = _override_fetcher
    correlation_routes.get_unified_fetcher = _override_fetcher
    return TestClient(app)


def test_correlation_matrix_returns_symmetric_values() -> None:
    client = _build_client()

    response = client.post(
        "/api/correlation/matrix",
        json={"symbols": ["RELIANCE", "TCS", "HDFCBANK"], "period": "1Y", "frequency": "daily"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["symbols"] == ["RELIANCE", "TCS", "HDFCBANK"]
    matrix = payload["matrix"]
    assert len(matrix) == 3
    assert all(len(row) == 3 for row in matrix)
    for row_index, row in enumerate(matrix):
        for col_index, value in enumerate(row):
            assert -1.0 <= value <= 1.0
            assert value == matrix[col_index][row_index]
            if row_index == col_index:
                assert value == 1.0


def test_correlation_rolling_returns_series_and_valid_regimes() -> None:
    client = _build_client()

    response = client.post(
        "/api/correlation/rolling",
        json={"symbol1": "RELIANCE", "symbol2": "TCS", "window": 5, "period": "3Y"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["series"]
    assert {"current", "avg", "min", "max", "regimes"} <= set(payload)
    assert payload["min"] <= payload["current"] <= payload["max"]
    assert all("date" in point and "correlation" in point for point in payload["series"])
    assert all(regime["label"] in {"high", "medium", "low"} for regime in payload["regimes"])


def test_correlation_clusters_returns_assignments_and_tree() -> None:
    client = _build_client()

    response = client.post(
        "/api/correlation/clusters",
        json={"symbols": ["RELIANCE", "TCS", "HDFCBANK", "ICICIBANK"], "period": "1Y", "n_clusters": 2},
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload["clusters"]) == 2
    flattened = sorted(symbol for cluster in payload["clusters"] for symbol in cluster["symbols"])
    assert flattened == ["HDFCBANK", "ICICIBANK", "RELIANCE", "TCS"]
    assert "children" in payload["dendrogram"]
    assert isinstance(payload["dendrogram"]["children"], list)


START = datetime(2026, 3, 2, tzinfo=timezone.utc)  # a Monday
# Daily returns in percent. TCS moves as AAPL does, BTC the other way.
MOVES = [1, -2, 3, -1, 2, -3, 1, 2, -1, 3]


class _MarketFetcher:
    """Three markets with their own opening hour (UTC) and trading days."""

    def __init__(self, tcs_holiday: int | None = None, bad_close: float | None = None, start: datetime = START) -> None:
        self.start = start
        self.tcs_holiday = tcs_holiday
        self.bad_close = bad_close

    async def fetch_history(self, ticker: str, range_str: str = "1y", interval: str = "1d") -> dict[str, Any]:  # noqa: ARG002
        hour, sign = {
            "AAPL": (14.5, 1), "MSFT": (14.5, 1), "TCS.NS": (3.75, 1), "BTC-USD": (0, -1), "NEW": (14.5, 1),
            # Sydney, Auckland and London open before midnight UTC for part of the year
            "BHP.AX": (-1, 1), "SPK.NZ": (-3, 1), "GBPUSD=X": (-1, 1), "^AXJO": (-1, 1),
        }[ticker]
        price, stamps, closes = 100.0, [], []
        weekdays = 0
        for day in range(14):
            opened = self.start + timedelta(days=day, hours=hour)
            weekday = day % 7 < 5
            if weekday:
                price *= 1 + sign * MOVES[weekdays] / 100
                weekdays += 1
            elif ticker != "BTC-USD":
                continue
            if ticker == "TCS.NS" and day == self.tcs_holiday:
                continue
            stamps.append(int(opened.timestamp()))
            closes.append(price)
        if ticker == "NEW":
            stamps, closes = stamps[-1:], closes[-1:]
        if self.bad_close is not None and ticker == "TCS.NS":
            closes[4] = self.bad_close
        quote = {"open": closes, "high": closes, "low": closes, "close": closes, "volume": [1] * len(closes)}
        # Only an index comes straight from Yahoo; the adapters leave "meta" out
        meta = {"meta": {"exchangeTimezoneName": "Australia/Sydney"}} if ticker == "^AXJO" else {}
        return {"chart": {"result": [{**meta, "timestamp": stamps, "indicators": {"quote": [quote]}}]}}


def _market_client(monkeypatch, **kwargs) -> TestClient:
    async def fetcher() -> _MarketFetcher:
        return _MarketFetcher(**kwargs)

    async def nothing_cached(*args, **kwargs) -> None:
        return None

    client = _build_client()
    monkeypatch.setattr(correlation_routes, "get_unified_fetcher", fetcher)
    monkeypatch.setattr(correlation_routes.cache_instance, "get", nothing_cached)
    monkeypatch.setattr(correlation_routes.cache_instance, "set", nothing_cached)
    return client


def test_matrix_compares_markets_that_open_at_different_hours(monkeypatch) -> None:
    client = _market_client(monkeypatch)
    symbols = ["AAPL", "MSFT", "TCS.NS", "BTC-USD"]
    response = client.post("/api/correlation/matrix", json={"symbols": symbols, "period": "1M"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["symbols"] == symbols
    signs = [1, 1, 1, -1]
    for row, a in zip(payload["matrix"], signs):
        assert row == pytest.approx([a * b for b in signs], abs=0.001)
    assert (payload["period_start"], payload["period_end"]) == ("2026-03-03", "2026-03-13")


@pytest.mark.parametrize("market", [{"tcs_holiday": 2}, {"tcs_holiday": 9}, {"bad_close": 0.0}, {"bad_close": -1.0}])
def test_a_day_without_a_price_in_one_market_is_left_out_for_all(monkeypatch, market) -> None:
    """The next return then runs from the last day that both have."""
    client = _market_client(monkeypatch, **market)
    payload = client.post("/api/correlation/matrix", json={"symbols": ["AAPL", "TCS.NS"], "period": "1M"}).json()
    assert payload["matrix"][0][1] == 1.0


@pytest.mark.parametrize("module, period", [(correlation_routes, ["1Y"]), (risk_routes, [])])
def test_the_return_after_a_holiday_runs_from_the_last_shared_day(monkeypatch, module, period) -> None:
    async def fetcher() -> _MarketFetcher:
        return _MarketFetcher(tcs_holiday=2)

    monkeypatch.setattr(module, "get_unified_fetcher", fetcher)
    returns = asyncio.run(module._load_returns_frame(["AAPL", "TCS.NS"], *period))
    # Tuesday -2%; Wednesday's +3% and Thursday's -1% are one move
    for symbol in ("AAPL", "TCS.NS"):
        assert returns[symbol].tolist()[:2] == pytest.approx([-0.02, 1.03 * 0.99 - 1])


@pytest.mark.parametrize("module, period", [(correlation_routes, ["1Y"]), (risk_routes, [])])
# London is an hour ahead of UTC from the end of March
@pytest.mark.parametrize("symbol, start", [("BHP.AX", 0), ("^AXJO", 0), ("SPK.NZ", 0), ("GBPUSD=X", 28)])
def test_a_market_that_opens_before_midnight_utc_keeps_its_day(monkeypatch, module, period, symbol, start) -> None:
    async def fetcher() -> _MarketFetcher:
        return _MarketFetcher(start=START + timedelta(days=start))

    monkeypatch.setattr(module, "get_unified_fetcher", fetcher)
    returns = asyncio.run(module._load_returns_frame(["AAPL", symbol], *period))
    assert returns["AAPL"].tolist() == pytest.approx([move / 100 for move in MOVES[1:]])
    assert returns[symbol].tolist() == pytest.approx(returns["AAPL"].tolist())
    assert returns.index[0] == pd.Timestamp("2026-03-03") + pd.Timedelta(days=start)


def test_an_unknown_time_zone_counts_as_utc() -> None:
    close = pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2026-03-02T23:00Z", "2026-03-03T23:00Z"]))
    for name in ("Mars/Olympus", "../etc"):
        payload = {"chart": {"result": [{"meta": {"exchangeTimezoneName": name}}]}}
        assert closes_by_trading_day(close, "X", payload).index[0] == pd.Timestamp("2026-03-02")


def test_a_symbol_with_one_price_does_not_empty_the_matrix(monkeypatch) -> None:
    client = _market_client(monkeypatch)
    payload = client.post("/api/correlation/matrix", json={"symbols": ["AAPL", "NEW", "TCS.NS"], "period": "1M"}).json()
    assert payload["symbols"] == ["AAPL", "TCS.NS"]


def test_rolling_and_clusters_compare_markets_too(monkeypatch) -> None:
    client = _market_client(monkeypatch)
    rolling = client.post("/api/correlation/rolling", json={"symbol1": "AAPL", "symbol2": "TCS.NS", "window": 5})
    assert rolling.status_code == 200
    assert [point["correlation"] for point in rolling.json()["series"]] == [1.0] * 5
    assert rolling.json()["series"][-1]["date"] == "2026-03-13"
    clusters = client.post("/api/correlation/clusters", json={"symbols": ["AAPL", "TCS.NS", "BTC-USD"], "n_clusters": 2})
    assert [cluster["symbols"] for cluster in clusters.json()["clusters"]] == [["AAPL", "TCS.NS"], ["BTC-USD"]]


def test_portfolio_risk_covers_markets_that_open_at_different_hours(monkeypatch) -> None:
    async def fetcher() -> _MarketFetcher:
        return _MarketFetcher()

    monkeypatch.setattr(risk_routes, "get_unified_fetcher", fetcher)
    returns = asyncio.run(risk_routes._load_returns_frame(["AAPL", "TCS.NS", "BTC-USD"]))
    assert list(returns.columns) == ["AAPL", "TCS.NS", "BTC-USD"]
    assert returns["AAPL"].tolist() == pytest.approx([move / 100 for move in MOVES[1:]])
    assert returns["TCS.NS"].tolist() == pytest.approx(returns["AAPL"].tolist())


@pytest.mark.parametrize("closes, status", [([100, 101], 404), ([100, 101, 99], 200)])
def test_portfolio_risk_needs_two_returns(monkeypatch, closes, status) -> None:
    class Fetcher:
        async def fetch_history(self, *args, **kwargs) -> dict[str, Any]:
            stamps = [int((START + timedelta(days=day)).timestamp()) for day in range(len(closes))]
            quote = {"open": closes, "high": closes, "low": closes, "close": closes, "volume": [1] * len(closes)}
            return {"chart": {"result": [{"timestamp": stamps, "indicators": {"quote": [quote]}}]}}

    async def fetcher() -> Fetcher:
        return Fetcher()

    monkeypatch.setattr(risk_routes, "get_unified_fetcher", fetcher)
    app = FastAPI()
    app.include_router(risk_routes.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: _DummyUser()
    app.dependency_overrides[get_db] = lambda: None
    response = TestClient(app).post("/api/risk/portfolio", json={"symbols": ["AAPL"]})
    assert response.status_code == status
    if status == 200:
        assert None not in response.json().values()
