from __future__ import annotations

import asyncio

import httpx

from backend.realtime import binance_ws
from backend.realtime.binance_ws import (
    BinanceDerivativesFeed,
    BinanceDerivativesState,
    WINDOW_SECONDS,
    app_symbol,
    parse_force_order,
)

NOW = 1_800_000_000.0


def test_state_combines_market_data_and_rolling_liquidations() -> None:
    state = BinanceDerivativesState()
    state.mark_stream_connected(NOW - 3600)
    state.update_market("BTC-USD", funding_rate_8h=0.0001, open_interest_usd=9e9, ts=NOW)
    state.update_market("ETH-USD", funding_rate_8h=-0.0002, open_interest_usd=5e9, ts=NOW)
    state.ingest_liquidation("BTC-USD", 1000, "long", NOW - 60)
    state.ingest_liquidation("BTC-USD", 400, "short", NOW - 30)
    state.ingest_liquidation("BTC-USD", 999, "long", NOW - WINDOW_SECONDS - 10)  # outside 24 h

    snap = state.snapshot(limit=10, now=NOW)
    btc = snap["items"][0]
    assert btc["symbol"] == "BTC-USD"
    assert btc["long_liquidations_24h"] == 1000
    assert btc["short_liquidations_24h"] == 400
    assert btc["open_interest_usd"] == 9e9  # exchange value, never derived from liquidations
    assert snap["totals"]["open_interest_usd"] == 14e9
    assert snap["liquidations_since"].startswith("2027-01-15T07")


def test_state_goes_stale_without_fresh_market_data() -> None:
    state = BinanceDerivativesState()
    assert state.has_data(now=NOW) is False
    state.update_market("BTC-USD", funding_rate_8h=0.0, open_interest_usd=1.0, ts=NOW)
    assert state.has_data(now=NOW + 60) is True
    assert state.has_data(now=NOW + 3600) is False


def test_parse_force_order_maps_side_and_symbol() -> None:
    msg = {"e": "forceOrder", "E": 1_800_000_000_500, "o": {"s": "BTCUSDT", "S": "SELL", "q": "0.5", "p": "60000", "ap": "60010", "z": "0.5", "T": 1_800_000_000_400}}
    assert parse_force_order(msg) == ("BTC-USD", 30005.0, "long", 1_800_000_000.4)
    msg["o"]["S"] = "BUY"
    assert parse_force_order(msg)[2] == "short"
    assert parse_force_order({"o": {"s": "X", "ap": "0", "z": "0"}}) is None
    assert app_symbol("ETHUSDT") == "ETH-USD"


def test_poll_once_reads_coin_perps_and_normalises_funding() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/fapi/v1/exchangeInfo":
            return httpx.Response(200, json={"symbols": [
                {"symbol": "BTCUSDT", "contractType": "PERPETUAL", "quoteAsset": "USDT", "status": "TRADING", "underlyingType": "COIN"},
                {"symbol": "GTCUSDT", "contractType": "PERPETUAL", "quoteAsset": "USDT", "status": "TRADING", "underlyingType": "COIN"},
                {"symbol": "TSLAUSDT", "contractType": "PERPETUAL", "quoteAsset": "USDT", "status": "TRADING", "underlyingType": "EQUITY"},
            ]})
        if path == "/fapi/v1/ticker/24hr":
            return httpx.Response(200, json=[
                {"symbol": "BTCUSDT", "quoteVolume": "1000", "lastPrice": "60000"},
                {"symbol": "GTCUSDT", "quoteVolume": "10", "lastPrice": "1"},
                {"symbol": "TSLAUSDT", "quoteVolume": "5000", "lastPrice": "400"},
            ])
        if path == "/fapi/v1/premiumIndex":
            return httpx.Response(200, json=[
                {"symbol": "BTCUSDT", "markPrice": "60000", "lastFundingRate": "0.0001"},
                {"symbol": "GTCUSDT", "markPrice": "2", "lastFundingRate": "0.0002"},
                {"symbol": "TSLAUSDT", "markPrice": "400", "lastFundingRate": "0.0003"},
            ])
        if path == "/fapi/v1/fundingInfo":
            return httpx.Response(200, json=[{"symbol": "GTCUSDT", "fundingIntervalHours": 4}])
        if path == "/fapi/v1/openInterest":
            oi = {"BTCUSDT": "100", "GTCUSDT": "50"}[request.url.params["symbol"]]
            return httpx.Response(200, json={"openInterest": oi})
        return httpx.Response(404)

    state = BinanceDerivativesState()
    feed = BinanceDerivativesFeed(state)
    feed._client = httpx.AsyncClient(base_url=binance_ws.REST_BASE, transport=httpx.MockTransport(handler))
    assert asyncio.run(feed.poll_once()) == 2
    rows = {r["symbol"]: r for r in state.snapshot()["items"]}
    assert set(rows) == {"BTC-USD", "GTC-USD"}  # equity perp excluded
    assert rows["BTC-USD"]["open_interest_usd"] == 6_000_000
    assert rows["GTC-USD"]["funding_rate_8h"] == 0.0004  # 4 h rate scaled to 8 h
