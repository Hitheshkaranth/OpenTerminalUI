from __future__ import annotations

import asyncio
from datetime import datetime

import pandas as pd

from backend.services import sector_rotation


class _NoCache:
    def build_key(self, *parts, **kw):  # noqa: ANN001
        return "k"

    async def get(self, key):  # noqa: ANN001
        return None

    async def set(self, key, value, ttl=0):  # noqa: ANN001
        self.saved = (value, ttl)


def _frame(tickers: list[str], empty: set[str]) -> pd.DataFrame:
    dates = pd.date_range(end=datetime(2026, 12, 20), periods=104, freq="W")
    data = {}
    for i, t in enumerate(tickers):
        data[t] = float("nan") if t in empty else [100 + j * (0.1 + i * 0.01) + (j % 7) for j in range(104)]
    return pd.DataFrame(data, index=dates)


def test_india_benchmark_uses_valid_yahoo_symbols(monkeypatch) -> None:
    seen = {}

    def _download(tickers, **kw):  # noqa: ANN001
        seen["tickers"] = tickers
        close = _frame(tickers, empty=set())
        return pd.concat({"Close": close}, axis=1)

    cache = _NoCache()
    monkeypatch.setattr(sector_rotation, "cache", cache)
    monkeypatch.setattr(sector_rotation.yf, "download", _download)
    out = asyncio.run(sector_rotation.fetch_sector_rotation("^NSEI"))
    assert "^NSEBANK" in seen["tickers"] and "^CNXIT" in seen["tickers"]
    assert not any(t.endswith(".NS") for t in seen["tickers"])
    assert out["sectors"], out
    names = {s["symbol"]: s.get("name") for s in out["sectors"]}
    assert names["^CNXIT"] == "NIFTY IT"
    assert out["mock"] is False


def test_all_empty_sectors_is_not_cached(monkeypatch) -> None:
    def _download(tickers, **kw):  # noqa: ANN001
        close = _frame(tickers, empty=set(tickers[1:]))
        return pd.concat({"Close": close}, axis=1)

    cache = _NoCache()
    monkeypatch.setattr(sector_rotation, "cache", cache)
    monkeypatch.setattr(sector_rotation.yf, "download", _download)
    out = asyncio.run(sector_rotation.fetch_sector_rotation("^NSEI"))
    assert out["sectors"] == []
    assert out.get("error")
    assert not hasattr(cache, "saved")
