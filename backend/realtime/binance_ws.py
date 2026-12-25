"""Crypto derivatives from Binance USD-M futures (public data, no API key).

Two feeds fill one state object:

* A REST poll (every 60 s) of the most-traded coin perpetuals: funding rate
  (normalised to 8 h), open interest in USD and mark price.
* The ``!forceOrder@arr`` WebSocket: liquidation orders, kept in a rolling 24 h
  window. Binance sends at most one liquidation per symbol per second on this
  stream, so the totals are a lower bound, and they only cover the time since
  the stream connected (``liquidations_since``).

/api/v1/crypto/derivatives serves this state while it is fresh and falls back
to labelled estimates when Binance is unreachable (for example, from regions
where Binance futures are blocked).
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

import httpx

logger = logging.getLogger(__name__)


class _QuietBinanceRequests(logging.Filter):
    """The poll makes ~60 requests a minute; keep them out of httpx's INFO request log."""

    def filter(self, record: logging.LogRecord) -> bool:
        return not (record.levelno <= logging.INFO and "fapi.binance.com" in record.getMessage())


logging.getLogger("httpx").addFilter(_QuietBinanceRequests())

REST_BASE = "https://fapi.binance.com"
WS_URL = "wss://fstream.binance.com/ws/!forceOrder@arr"
POLL_SECONDS = 60.0
TOP_SYMBOLS = 60
STALE_AFTER_SECONDS = 600.0
WINDOW_SECONDS = 24 * 3600.0
EXCHANGE_INFO_TTL = 3600.0


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()


def app_symbol(binance_symbol: str) -> str:
    """BTCUSDT -> BTC-USD, the symbol form the rest of the app uses."""
    s = (binance_symbol or "").strip().upper()
    return f"{s[:-4]}-USD" if s.endswith("USDT") else s


@dataclass
class _Market:
    funding_rate_8h: float = 0.0
    open_interest_usd: float = 0.0
    updated_at: float = 0.0


@dataclass
class _Liquidations:
    events: deque = field(default_factory=deque)  # (ts, usd, side)


class BinanceDerivativesState:
    def __init__(self) -> None:
        self._markets: dict[str, _Market] = {}
        self._liqs: dict[str, _Liquidations] = {}
        self._market_updated_at = 0.0
        self.liquidations_since: float | None = None

    def reset(self) -> None:
        self._markets.clear()
        self._liqs.clear()
        self._market_updated_at = 0.0
        self.liquidations_since = None

    def has_data(self, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        return bool(self._markets) and now - self._market_updated_at <= STALE_AFTER_SECONDS

    def update_market(self, symbol: str, *, funding_rate_8h: float, open_interest_usd: float, ts: float | None = None) -> None:
        token = (symbol or "").strip().upper()
        if not token:
            return
        ts = time.time() if ts is None else ts
        self._markets[token] = _Market(float(funding_rate_8h), max(0.0, float(open_interest_usd)), ts)
        self._market_updated_at = max(self._market_updated_at, ts)

    def mark_stream_connected(self, ts: float | None = None) -> None:
        if self.liquidations_since is None:
            self.liquidations_since = time.time() if ts is None else ts

    def ingest_liquidation(self, symbol: str, usd: float, side: str, ts: float | None = None) -> None:
        """side: "long" when a long position was liquidated, "short" otherwise."""
        token = (symbol or "").strip().upper()
        if not token or usd <= 0:
            return
        ts = time.time() if ts is None else ts
        bucket = self._liqs.setdefault(token, _Liquidations())
        bucket.events.append((ts, float(usd), "short" if side == "short" else "long"))
        self._prune(bucket, ts)

    @staticmethod
    def _prune(bucket: _Liquidations, now: float) -> None:
        while bucket.events and now - bucket.events[0][0] > WINDOW_SECONDS:
            bucket.events.popleft()

    def snapshot(self, limit: int = 40, now: float | None = None) -> dict[str, Any]:
        now = time.time() if now is None else now
        items = []
        for symbol, market in self._markets.items():
            longs = shorts = 0.0
            bucket = self._liqs.get(symbol)
            if bucket:
                self._prune(bucket, now)
                for ts, usd, side in bucket.events:
                    if now - ts > WINDOW_SECONDS:  # an out-of-order old event
                        continue
                    if side == "short":
                        shorts += usd
                    else:
                        longs += usd
            items.append({
                "symbol": symbol,
                "funding_rate_8h": market.funding_rate_8h,
                "open_interest_usd": market.open_interest_usd,
                "long_liquidations_24h": longs,
                "short_liquidations_24h": shorts,
                "liquidations_24h": longs + shorts,
                "updated_at": _iso(market.updated_at),
            })
        items.sort(key=lambda row: row["open_interest_usd"], reverse=True)
        trimmed = items[: max(1, int(limit))]
        totals = {
            key: sum(float(row[key]) for row in trimmed)
            for key in ("open_interest_usd", "long_liquidations_24h", "short_liquidations_24h", "liquidations_24h")
        }
        since = self.liquidations_since
        if since is not None:
            since = max(since, now - WINDOW_SECONDS)
        return {
            "items": trimmed,
            "totals": totals,
            "liquidations_since": _iso(since) if since is not None else None,
            "ts": _iso(now),
        }


def parse_force_order(message: dict[str, Any]) -> tuple[str, float, str, float] | None:
    """A forceOrder event -> (app symbol, USD size, liquidated side, ts seconds)."""
    order = message.get("o") if isinstance(message, dict) else None
    if not isinstance(order, dict):
        return None
    try:
        price = float(order.get("ap") or order.get("p") or 0)
        qty = float(order.get("z") or order.get("q") or 0)
        ts = float(order.get("T") or message.get("E") or 0) / 1000.0 or time.time()
    except (TypeError, ValueError):
        return None
    usd = price * qty
    if usd <= 0:
        return None
    # The exchange sells to close a liquidated long and buys to close a liquidated short.
    side = "long" if str(order.get("S", "")).upper() == "SELL" else "short"
    return app_symbol(str(order.get("s", ""))), usd, side, ts


class BinanceDerivativesFeed:
    def __init__(self, state: BinanceDerivativesState) -> None:
        self.state = state
        self._tasks: list[asyncio.Task] = []
        self._client: httpx.AsyncClient | None = None
        self._coin_perps: set[str] = set()
        self._coin_perps_at = 0.0

    async def start(self) -> None:
        if self._tasks:
            return
        self._client = httpx.AsyncClient(base_url=REST_BASE, timeout=15.0, headers={"User-Agent": "OpenTerminalUI"})
        self._tasks = [
            asyncio.create_task(self._poll_loop(), name="binance-derivatives-poll"),
            asyncio.create_task(self._stream_loop(), name="binance-liquidations"),
        ]

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        self._tasks = []
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def _get(self, path: str, **params: Any) -> Any:
        assert self._client is not None
        resp = await self._client.get(path, params=params or None)
        resp.raise_for_status()
        return resp.json()

    async def _refresh_coin_perps(self) -> None:
        if self._coin_perps and time.time() - self._coin_perps_at < EXCHANGE_INFO_TTL:
            return
        info = await self._get("/fapi/v1/exchangeInfo")
        self._coin_perps = {
            s["symbol"]
            for s in info.get("symbols", [])
            if s.get("contractType") == "PERPETUAL"
            and s.get("quoteAsset") == "USDT"
            and s.get("status") == "TRADING"
            and s.get("underlyingType") == "COIN"
        }
        self._coin_perps_at = time.time()

    async def poll_once(self) -> int:
        await self._refresh_coin_perps()
        tickers, premium, funding_info = await asyncio.gather(
            self._get("/fapi/v1/ticker/24hr"),
            self._get("/fapi/v1/premiumIndex"),
            self._get("/fapi/v1/fundingInfo"),
        )
        ranked = sorted(
            (t for t in tickers if t.get("symbol") in self._coin_perps),
            key=lambda t: float(t.get("quoteVolume") or 0),
            reverse=True,
        )[:TOP_SYMBOLS]
        marks = {p["symbol"]: p for p in premium if isinstance(p, dict) and "symbol" in p}
        intervals = {f["symbol"]: float(f.get("fundingIntervalHours") or 8) for f in funding_info if isinstance(f, dict)}
        sem = asyncio.Semaphore(8)

        async def open_interest(symbol: str) -> float | None:
            async with sem:
                try:
                    return float((await self._get("/fapi/v1/openInterest", symbol=symbol))["openInterest"])
                except Exception:
                    return None

        contracts = await asyncio.gather(*(open_interest(t["symbol"]) for t in ranked))
        now = time.time()
        updated = 0
        for ticker, oi in zip(ranked, contracts):
            symbol = ticker["symbol"]
            mark = marks.get(symbol)
            if oi is None or mark is None:
                continue
            price = float(mark.get("markPrice") or ticker.get("lastPrice") or 0)
            rate = float(mark.get("lastFundingRate") or 0)
            hours = intervals.get(symbol, 8.0) or 8.0
            self.state.update_market(
                app_symbol(symbol),
                funding_rate_8h=rate * (8.0 / hours),
                open_interest_usd=oi * price,
                ts=now,
            )
            updated += 1
        return updated

    async def _poll_loop(self) -> None:
        delay = POLL_SECONDS
        while True:
            try:
                count = await self.poll_once()
                logger.debug("binance derivatives: %d markets", count)
                delay = POLL_SECONDS
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                # 451/403 means Binance futures is blocked from this network; back off quietly.
                logger.warning("binance derivatives poll failed: %s", exc)
                delay = min(delay * 2, 1800.0)
            await asyncio.sleep(delay)

    async def _stream_loop(self) -> None:
        import websockets

        delay = 5.0
        while True:
            try:
                async with websockets.connect(WS_URL, ping_interval=180, open_timeout=15) as ws:
                    self.state.mark_stream_connected()
                    delay = 5.0
                    async for raw in ws:
                        try:
                            parsed = parse_force_order(json.loads(raw))
                        except ValueError:
                            continue
                        if parsed:
                            symbol, usd, side, ts = parsed
                            self.state.ingest_liquidation(symbol, usd, side, ts)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("binance liquidation stream: %s; retrying in %.0fs", exc, delay)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 900.0)


def feed_enabled() -> bool:
    return os.getenv("BINANCE_DERIVATIVES_ENABLED", "1").strip().lower() not in {"0", "false", "no", "off"}


_binance_derivatives_state = BinanceDerivativesState()
_feed: BinanceDerivativesFeed | None = None


def get_binance_derivatives_state() -> BinanceDerivativesState:
    return _binance_derivatives_state


def get_binance_derivatives_feed() -> BinanceDerivativesFeed:
    global _feed
    if _feed is None:
        _feed = BinanceDerivativesFeed(_binance_derivatives_state)
    return _feed
