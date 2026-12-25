from __future__ import annotations

from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.routes import backtests as backtests_route
from backend.core import param_optimizer
from backend.core.historical_data_service import HistoricalDataService, OhlcvBar, clamp_intraday_start
from backend.services import backtest_jobs
from backend.services.backtest_jobs import BacktestJobRequest, BacktestJobService


def _bar(ts: str, px: float) -> OhlcvBar:
    return OhlcvBar(date=ts, open=px, high=px + 1, low=px - 1, close=px, volume=100)


class _EmptyProvider:
    def __init__(self) -> None:
        self.intraday_calls: list[tuple[str, str, str]] = []

    def get_daily_ohlcv(self, symbol, start, end):  # noqa: ANN001
        return []

    def get_intraday_ohlcv(self, symbol, start, end, interval):  # noqa: ANN001
        self.intraday_calls.append((start, end, interval))
        return []


class _IntradayProvider(_EmptyProvider):
    def get_intraday_ohlcv(self, symbol, start, end, interval):  # noqa: ANN001
        self.intraday_calls.append((start, end, interval))
        return [_bar(f"2026-12-18 09:{15 + i:02d}:00", 100 + i) for i in range(10)]


def test_fetch_daily_without_synthetic_returns_empty() -> None:
    service = HistoricalDataService(provider=_EmptyProvider())
    _, bars = service.fetch_daily_ohlcv("ZZZNOTREAL", market="NSE", start="2026-01-01", end="2026-02-01", allow_synthetic=False)
    assert bars == []
    # Legacy callers still get the synthetic fallback by default.
    _, legacy = service.fetch_daily_ohlcv("ZZZNOTREAL", market="NSE", start="2026-01-01", end="2026-02-01")
    assert legacy


def test_backtest_job_fails_for_unknown_ticker(monkeypatch) -> None:
    service = HistoricalDataService(provider=_EmptyProvider())
    monkeypatch.setattr(backtest_jobs, "get_historical_data_service", lambda: service)
    job = BacktestJobService()
    with pytest.raises(ValueError, match="No daily price data available for ZZZNOTREAL"):
        job._load_frame(BacktestJobRequest(symbol="ZZZNOTREAL", market="NSE", start="2026-01-01", end="2026-02-01"))


def test_backtest_job_uses_requested_intraday_timeframe(monkeypatch) -> None:
    provider = _IntradayProvider()
    service = HistoricalDataService(provider=provider)
    monkeypatch.setattr(backtest_jobs, "get_historical_data_service", lambda: service)
    job = BacktestJobService()
    _, bars, _, frame, source = job._load_frame(
        BacktestJobRequest(symbol="RELIANCE", market="NSE", start="2026-12-01", end="2026-12-20", timeframe="15m")
    )
    assert provider.intraday_calls and provider.intraday_calls[0][2] == "15m"
    assert len(frame) == 10
    assert frame["date"].iloc[0].endswith("09:15:00")
    assert source == "real"


def test_intraday_job_without_data_fails_instead_of_synthetic(monkeypatch) -> None:
    service = HistoricalDataService(provider=_EmptyProvider())
    monkeypatch.setattr(backtest_jobs, "get_historical_data_service", lambda: service)
    with pytest.raises(ValueError, match="No 1h price data"):
        BacktestJobService()._load_frame(BacktestJobRequest(symbol="QAFAKE", market="NSE", timeframe="1h"))


def test_clamp_intraday_start_respects_provider_window() -> None:
    today = date.today()
    old = (today - timedelta(days=100)).isoformat()
    clamped = clamp_intraday_start(old, today.isoformat(), "15m")
    assert clamped == (today - timedelta(days=59)).isoformat()
    assert clamp_intraday_start(old, today.isoformat(), "1d") == old
    recent = (today - timedelta(days=3)).isoformat()
    assert clamp_intraday_start(recent, today.isoformat(), "1m") == recent


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(backtests_route.router, prefix="/api")
    app.dependency_overrides[backtests_route.get_current_user] = lambda: type("U", (), {"id": "qa-user"})()
    return TestClient(app)


def test_submit_passes_timeframe_to_job(monkeypatch) -> None:
    captured: dict = {}

    class _Svc:
        async def submit(self, req, user_id=None):  # noqa: ANN001
            captured["req"] = req
            return "run-1"

    monkeypatch.setattr(backtests_route, "get_backtest_job_service", lambda: _Svc())
    resp = _client().post("/api/backtests", json={"symbol": "RELIANCE", "timeframe": "15m"})
    assert resp.status_code == 200, resp.text
    assert captured["req"].timeframe == "15m"
    bad = _client().post("/api/backtests", json={"symbol": "RELIANCE", "timeframe": "7m"})
    assert bad.status_code == 422


def test_optimize_custom_strategy_is_400(monkeypatch) -> None:
    def _no_fetch():
        raise AssertionError("must not fetch data for an unsupported strategy")

    monkeypatch.setattr(param_optimizer, "get_historical_data_service", _no_fetch)
    resp = _client().post(
        "/api/v1/backtest/optimize",
        json={"symbol": "RELIANCE", "strategy": "custom", "param_space": {"p1": [1, 2]}},
    )
    assert resp.status_code == 400
    assert "not supported" in resp.json()["detail"]


def test_opt_in_synthetic_runs_and_is_labelled(monkeypatch) -> None:
    service = HistoricalDataService(provider=_EmptyProvider())
    monkeypatch.setattr(backtest_jobs, "get_historical_data_service", lambda: service)
    job = BacktestJobService()
    for tf in ("1d", "1h"):
        _, bars, _, frame, source = job._load_frame(
            BacktestJobRequest(symbol="QAFAKE", market="NSE", start="2026-11-01", end="2026-12-20",
                               timeframe=tf, allow_synthetic=True)
        )
        assert bars and len(frame) == len(bars)
        assert source == "synthetic"
