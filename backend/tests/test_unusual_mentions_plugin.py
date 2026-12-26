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


# Error bodies as the AssetFeed API sends them.
BAD_KEY = {"success": False, "error": {"code": "invalid_api_key", "message": "Invalid or revoked API key."}}
TOO_MANY_DAYS = {"success": False, "error": {
    "code": "tier_restricted", "message": "Your Free plan includes up to 7 days of history; you asked for 30."}}
# Seven days ending the day before yesterday, as a short-history key receives them.
WEEK = [{"date": f"2026-12-{d}", "value": v} for d, v in zip(range(17, 24), [40, 50, 45, 55, 48, 52, 300])]


def test_rejected_key_is_reported_once(monkeypatch):
    plugin, ctx, calls = _plugin(lambda r: httpx.Response(401, json=BAD_KEY), monkeypatch)

    async def go():
        assert await plugin.check("NASDAQ:AAPL", "stock", "AAPL") is None
        assert await plugin.check("NYSE:IBM", "stock", "IBM") is None
    asyncio.run(go())
    assert [c.url.params["days"] for c in calls] == ["30", "30"]
    assert [line for line in ctx.lines if "401" in line] == [
        "AssetFeed rejected the key (HTTP 401): check ASSETFEED_API_KEY"
    ]


def test_seven_day_key_still_flags_and_says_how_many_days(monkeypatch):
    def handler(request):
        if request.url.params["days"] != "7":
            return httpx.Response(403, json=TOO_MANY_DAYS)
        series = WEEK if request.url.params["kind"] == "mentions" else [{"date": "2026-12-23", "value": 71}]
        return httpx.Response(200, json={"success": True, "data": {"series": series}, "meta": None})

    plugin, ctx, calls = _plugin(handler, monkeypatch)
    flag = asyncio.run(plugin.check("NASDAQ:AAPL", "stock", "AAPL"))

    assert [(c.url.params["kind"], c.url.params["days"]) for c in calls] == [
        ("mentions", "30"), ("mentions", "7"), ("index", "7")
    ]
    assert flag["as_of"] == "2026-12-23" and flag["lean"].startswith("leans good")
    assert "This AssetFeed key does not allow 30 days of history (HTTP 403): using 7 days" in ctx.lines
    assert "its 6-day average" in ctx.lines[-1]
    # the shorter period is remembered
    asyncio.run(plugin.check("NYSE:IBM", "stock", "IBM"))
    assert calls[3].url.params["days"] == "7"


def test_key_refused_even_for_seven_days_is_reported(monkeypatch):
    plugin, ctx, calls = _plugin(lambda r: httpx.Response(403, json=TOO_MANY_DAYS), monkeypatch)
    assert asyncio.run(plugin.check("NASDAQ:AAPL", "stock", "AAPL")) is None
    assert [c.url.params["days"] for c in calls] == ["30", "7"]
    assert ctx.lines[-1] == "This AssetFeed key does not allow 7 days of history (HTTP 403)"


def test_no_seven_day_retry_while_rate_limited(monkeypatch):
    holder = []

    def handler(request):
        holder[0]._backoff_until = float("inf")  # another lookup was rate limited meanwhile
        return httpx.Response(403, json=TOO_MANY_DAYS)

    plugin, _, calls = _plugin(handler, monkeypatch)
    holder.append(plugin)

    async def go():
        await plugin.on_bar_close("NASDAQ:AAPL", {"v": 1})
        await asyncio.gather(*plugin._inflight.values())
        plugin._backoff_until = 0.0  # the pause is over: the same symbol is looked up again
        await plugin.on_bar_close("NASDAQ:AAPL", {"v": 1})
        assert len(plugin._inflight) == 1
        plugin._inflight["NASDAQ:AAPL"].cancel()
    asyncio.run(go())
    assert [c.url.params["days"] for c in calls] == ["30"]
    assert plugin._days == 7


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
