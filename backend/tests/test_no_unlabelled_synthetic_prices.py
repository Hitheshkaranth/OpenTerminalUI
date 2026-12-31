"""When the price provider has nothing, unlabelled endpoints must not invent bars."""
from __future__ import annotations

import asyncio

import pytest

from backend.api.routes import backtests, data
from backend.core import portfolio_backtest
from backend.core.historical_data_service import HistoricalDataService
from backend.portfolio_lab import service as portfolio_lab
from backend.reports import tearsheet_routes

START, END = "2025-01-01", "2025-12-31"


class _EmptyProvider:
    def get_daily_ohlcv(self, symbol, start, end):  # noqa: ANN001
        return []


@pytest.fixture(autouse=True)
def _empty_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    service = HistoricalDataService(provider=_EmptyProvider())
    for module in (backtests, data, portfolio_backtest, portfolio_lab, tearsheet_routes):
        monkeypatch.setattr(module, "get_historical_data_service", lambda: service)


def test_ohlcv_route_returns_no_bars() -> None:
    body = asyncio.run(data.get_ohlcv(symbol="ZZZNOTREAL", market="NSE", start=START, end=END, limit=500))
    assert body["bars"] == []


def test_vectorized_sweep_reports_insufficient_data() -> None:
    payload = backtests.VectorizedSweepPayload(
        symbol="ZZZNOTREAL", start=START, end=END, param_grid={"fast": [5], "slow": [20]}
    )
    sweep = asyncio.run(backtests.vectorized_backtest_sweep(payload))["sweep"]
    assert sweep["results"] == []
    assert sweep["best"] is None
    assert sweep["warning"] == "insufficient data"


def test_portfolio_backtest_leaves_out_assets_without_prices() -> None:
    result = portfolio_backtest.run_portfolio_backtest(assets=["ZZZNOTREAL", "YYYNOTREAL"], start=START, end=END)
    assert result["assets"] == []
    assert result["equity_curve"] == []


def test_portfolio_lab_benchmark_is_empty() -> None:
    lab = portfolio_lab.get_portfolio_lab_service()
    assert asyncio.run(lab._benchmark_series("ZZZNOTREAL", START, END)).empty


def test_tearsheet_benchmark_is_empty() -> None:
    assert tearsheet_routes._benchmark_curve("NSE", START, END) == []
