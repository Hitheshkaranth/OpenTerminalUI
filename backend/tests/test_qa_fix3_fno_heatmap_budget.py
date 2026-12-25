import asyncio
import time

import pytest

from backend.fno.routes import heatmap
from backend.fno.services.option_chain_fetcher import OptionChainFetcher


class _Tracker:
    def __init__(self, symbols):
        self._symbols = symbols

    def snapshot_universe(self):
        return self._symbols


class _SlowFetcher:
    def __init__(self, slow: set[str]):
        self.slow = slow
        self.active = 0
        self.max_active = 0

    async def get_option_chain(self, symbol, strike_range=20):  # noqa: ANN001
        self.active += 1
        self.max_active = max(self.max_active, self.active)
        try:
            await asyncio.sleep(5 if symbol in self.slow else 0.05)
            return {"totals": {"ce_oi_total": 100, "pe_oi_total": 120, "pcr_oi": 1.2}}
        finally:
            self.active -= 1


def test_heatmap_answers_within_budget_and_marks_pending(monkeypatch) -> None:
    symbols = [f"S{i}" for i in range(10)]
    fetcher = _SlowFetcher(slow={"S9"})
    monkeypatch.setattr(heatmap, "get_pcr_tracker", lambda: _Tracker(symbols))
    monkeypatch.setattr(heatmap, "get_option_chain_fetcher", lambda: fetcher)
    monkeypatch.setattr(heatmap, "HEATMAP_RESPONSE_BUDGET_SECONDS", 0.5)

    async def _run():
        started = time.monotonic()
        out = await heatmap.heatmap_oi()
        elapsed = time.monotonic() - started
        for task in list(heatmap._background):
            task.cancel()
        return out, elapsed

    out, elapsed = asyncio.run(_run())
    assert elapsed < 2
    assert fetcher.max_active > 1  # fetched concurrently, not one after another
    assert out["partial"] is True
    by_symbol = {row["symbol"]: row for row in out["items"]}
    assert by_symbol["S9"]["pending"] is True and by_symbol["S9"]["available"] is False
    assert by_symbol["S0"]["available"] is True and by_symbol["S0"]["pending"] is False


class _CountingSession:
    def __init__(self):
        self.calls = []

    def get(self, path, params):  # noqa: ANN001
        self.calls.append(path)
        if path.endswith("contract-info"):
            return {"expiryDates": ["29-Dec-2099"]}
        return {"records": {"expiryDates": ["29-Dec-2099"], "underlyingValue": 100, "data": [
            {"expiryDates": "29-Dec-2099", "strikePrice": 100, "CE": {"openInterest": 1}, "PE": {"openInterest": 2}}]}}


def test_expiry_calendar_and_raw_chain_are_reused() -> None:
    session = _CountingSession()
    fetcher = OptionChainFetcher(nse_session=session)
    assert fetcher._fetch_with_nse_api("RELIANCE")
    assert fetcher._fetch_with_nse_api("RELIANCE")
    assert session.calls == ["/api/option-chain-contract-info", "/api/option-chain-v3"]


@pytest.mark.asyncio
async def test_concurrent_identical_chain_requests_share_one_fetch(monkeypatch) -> None:
    class _Cache:
        def build_key(self, *args):
            return "k"

        async def get(self, *args):
            return None

        async def set(self, *args, **kwargs):
            pass

    fetcher = OptionChainFetcher(nse_session=_CountingSession(), cache=_Cache())
    calls = 0

    async def _build(*args, **kwargs):  # noqa: ANN002
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return {"symbol": "NIFTY"}

    monkeypatch.setattr(fetcher, "_build_option_chain", _build)
    results = await asyncio.gather(*(fetcher.get_option_chain("NIFTY") for _ in range(5)))
    assert calls == 1 and all(r == {"symbol": "NIFTY"} for r in results)
    assert fetcher._inflight == {}
