"""unusual_mentions_detector: HTTP is mocked with httpx.MockTransport, so no key or network is needed."""
import asyncio

import httpx
import pytest

from plugins.examples.unusual_mentions_detector import main as um


class Ctx:
    def __init__(self):
        self.lines = []

    def log(self, message):
        self.lines.append(message)


def _series(values, start_day=1):
    return [{"date": f"2026-12-{start_day + i:02d}", "value": v} for i, v in enumerate(values)]


def _ok(kind, values):
    return httpx.Response(200, json={"success": True, "data": {"kind": kind, "series": _series(values)}, "meta": None})


def _plugin(handler, monkeypatch, key="test-key"):
    if key:
        monkeypatch.setenv("ASSETFEED_API_KEY", key)
    else:
        monkeypatch.delenv("ASSETFEED_API_KEY", raising=False)
    calls = []

    def record(request):
        calls.append(request)
        return handler(request)

    client = httpx.AsyncClient(base_url=um.API_BASE, transport=httpx.MockTransport(record))
    plugin = um.PluginImpl(client=client)
    ctx = Ctx()
    asyncio.run(plugin.on_init(ctx))
    return plugin, ctx, calls


def test_without_key_it_logs_once_and_makes_no_calls(monkeypatch):
    plugin, ctx, calls = _plugin(lambda r: _ok("mentions", [1]), monkeypatch, key=None)

    async def go():
        for _ in range(3):
            await plugin.on_bar_close("NASDAQ:AAPL", {"v": 1})
    asyncio.run(go())
    assert calls == []
    assert len(ctx.lines) == 1 and "ASSETFEED_API_KEY" in ctx.lines[0]


def test_spike_is_flagged_with_source_as_of_and_lean(monkeypatch):
    def handler(request):
        kind = request.url.params["kind"]
        assert request.headers["Authorization"] == "Bearer test-key"
        assert request.url.host == "api.assetfeed.com"
        if kind == "mentions":
            return _ok("mentions", [40, 50, 45, 55, 48, 52, 47, 51, 49, 300])
        return _ok("index", [50, 52, 71])

    plugin, ctx, calls = _plugin(handler, monkeypatch)
    flag = asyncio.run(plugin.check("NASDAQ:AAPL", "stock", "AAPL"))
    assert flag["source"] == "AssetFeed" and flag["as_of"] == "2026-12-10"
    assert flag["kind"] == "attention" and flag["mentions"] == 300 and flag["ratio"] > 5
    assert flag["lean"].startswith("leans good")
    assert "not a buy/sell call" in ctx.lines[-1] and "Source: AssetFeed, as of 2026-12-10" in ctx.lines[-1]
    # the same day is never flagged twice
    assert asyncio.run(plugin.check("NASDAQ:AAPL", "stock", "AAPL")) is None


def test_quiet_symbol_below_minimum_does_not_fire(monkeypatch):
    plugin, _, _ = _plugin(lambda r: _ok("mentions", [1, 2, 1, 1, 2, 1, 1, 2, 1, 20]), monkeypatch)
    assert asyncio.run(plugin.check("NASDAQ:TINY", "stock", "TINY")) is None


def test_empty_and_error_responses_do_not_fire(monkeypatch):
    for response in (
        httpx.Response(200, json={"success": True, "data": {"series": []}}),
        httpx.Response(200, json={"success": False}),
        httpx.Response(422, json={"success": False, "error": {"code": "unsupported"}}),
        httpx.Response(200, text="not json"),
    ):
        plugin, _, _ = _plugin(lambda r, resp=response: resp, monkeypatch)
        assert asyncio.run(plugin.check("NASDAQ:AAPL", "stock", "AAPL")) is None


def test_429_pauses_all_lookups(monkeypatch):
    plugin, ctx, calls = _plugin(
        lambda r: httpx.Response(429, json={"success": False, "error": {"code": "credits_exhausted"}},
                                 headers={"Retry-After": "120"}),
        monkeypatch,
    )

    async def go():
        await plugin.on_bar_close("NASDAQ:AAPL", {"v": 1})
        await asyncio.gather(*plugin._inflight.values())
        await plugin.on_bar_close("NYSE:IBM", {"v": 1})  # paused: no new request
    asyncio.run(go())
    assert len(calls) == 1
    assert any("rate limit" in line for line in ctx.lines)
    assert plugin._backoff_until > 0


def test_hook_returns_immediately_and_caches_per_symbol(monkeypatch):
    plugin, _, calls = _plugin(lambda r: _ok("mentions", [10] * 10), monkeypatch)

    async def go():
        for _ in range(5):
            await plugin.on_bar_close("NASDAQ:AAPL", {"v": 1})
        await asyncio.gather(*plugin._inflight.values())
        await plugin.on_bar_close("NASDAQ:AAPL", {"v": 1})
    asyncio.run(go())
    assert len(calls) == 1  # one lookup despite six bars


@pytest.mark.parametrize("symbol,expected", [
    ("NASDAQ:AAPL", ("stock", "AAPL")),
    ("NYSE:BRK.B", ("stock", "BRK.B")),
    ("CRYPTO:BTC-USD", ("crypto", "bitcoin")),
    ("XNO-USD", ("crypto", "nano")),
    ("NSE:RELIANCE", None),
    ("BSE:TCS", None),
    ("RELIANCE.NS", None),
    ("CRYPTO:UNKNOWNCOIN-USD", None),
])
def test_scope_is_us_stocks_and_crypto_only(symbol, expected):
    assert um.classify(symbol) == expected
