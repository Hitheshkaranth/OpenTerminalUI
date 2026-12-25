"""Unusual mentions detector: an attention flag built on AssetFeed mention counts.

For each US stock or coin that closes a bar, the plugin looks up (at most once per
refresh window) AssetFeed's daily mention counts for the last 30 days and its daily
Sentiment Index. When the latest day's count jumps well above the symbol's own
trailing days, it logs a flag naming AssetFeed, the as-of date and the good/bad lean.

It is an attention flag, not a buy or sell call: it says people are talking about a
symbol far more than usual, nothing about where the price goes next.

Opt-in: without ASSETFEED_API_KEY the plugin logs one line and never touches the network.
Indian (NSE/BSE) symbols are skipped: AssetFeed's coverage there is thin.
"""
from __future__ import annotations

import asyncio
import os
import statistics
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any

import httpx

from backend.plugins.base import Plugin, PluginContext

API_BASE = "https://api.assetfeed.com/api/v2"
LOOKBACK_DAYS = 30
SHORT_LOOKBACK_DAYS = 7    # asked for when the key does not allow LOOKBACK_DAYS
MIN_HISTORY_DAYS = 8
MIN_MENTIONS = 25          # below this the day is too quiet to mean anything
RATIO_THRESHOLD = 3.0      # latest day vs trailing mean
Z_THRESHOLD = 3.0          # or latest day vs trailing mean in standard deviations
REFRESH_SECONDS = 6 * 3600  # daily data: no need to refetch on every bar
REQUEST_TIMEOUT = 10.0
BACKOFF_START = 60.0
BACKOFF_MAX = 3600.0

US_MARKETS = {"US", "NASDAQ", "NYSE", "AMEX", "ARCA", "BATS"}
SKIPPED_MARKETS = {"NSE", "BSE", "NFO", "BFO", "MCX", "CDS", "IN"}
CRYPTO_MARKETS = {"CRYPTO", "BINANCE", "COINBASE"}
CRYPTO_QUOTES = ("-USD", "-USDT", "-USDC", "USDT")

# AssetFeed identifies coins by slug.
CRYPTO_SLUGS = {
    "BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "xrp", "BNB": "bnb",
    "ADA": "cardano", "DOGE": "dogecoin", "TRX": "tron", "AVAX": "avalanche", "DOT": "polkadot",
    "LINK": "chainlink", "LTC": "litecoin", "BCH": "bitcoin-cash", "XLM": "stellar",
    "MATIC": "polygon", "POL": "polygon", "SHIB": "shiba-inu", "ATOM": "cosmos",
    "XMR": "monero", "UNI": "uniswap", "NEAR": "near", "APT": "aptos", "ARB": "arbitrum",
    "OP": "optimism", "SUI": "sui", "TON": "toncoin", "XNO": "nano", "NANO": "nano",
}


def classify(symbol: str) -> tuple[str, str] | None:
    """Map a hub symbol to AssetFeed's (class, identifier), or None when out of scope."""
    raw = str(symbol or "").strip().upper()
    market, _, ticker = raw.rpartition(":")
    if market in SKIPPED_MARKETS or ticker.endswith((".NS", ".BO")):
        return None
    if market in CRYPTO_MARKETS or ticker.endswith(CRYPTO_QUOTES):
        base = ticker
        for quote in CRYPTO_QUOTES:
            if base.endswith(quote):
                base = base[: -len(quote)].rstrip("-")
                break
        slug = CRYPTO_SLUGS.get(base)
        return ("crypto", slug) if slug else None
    if market and market not in US_MARKETS:
        return None
    if not ticker or not ticker.replace(".", "").replace("-", "").isalpha() or len(ticker) > 6:
        return None
    return ("stock", ticker)


def lean_label(index_value: float | None) -> str:
    """AssetFeed's Sentiment Index runs 0 (very bearish) to 100 (very bullish)."""
    if index_value is None:
        return "lean unknown"
    if index_value >= 60:
        return f"leans good ({index_value:.0f}/100)"
    if index_value <= 40:
        return f"leans bad ({index_value:.0f}/100)"
    return f"neutral ({index_value:.0f}/100)"


def evaluate(series: list[dict[str, Any]], min_days: int = MIN_HISTORY_DAYS) -> dict[str, Any] | None:
    """Compare the latest day with its own trailing days. Returns stats when it is unusual."""
    points = [p for p in series if isinstance(p, dict) and p.get("date") is not None and p.get("value") is not None]
    points.sort(key=lambda p: str(p["date"]))
    if len(points) < min_days:  # need some history before calling anything unusual
        return None
    latest = points[-1]
    today = float(latest["value"])
    baseline = [float(p["value"]) for p in points[:-1]][-LOOKBACK_DAYS:]
    mean = statistics.fmean(baseline)
    stdev = statistics.pstdev(baseline)
    if today < MIN_MENTIONS:
        return None
    ratio = today / mean if mean > 0 else float("inf")
    z = (today - mean) / stdev if stdev > 0 else (float("inf") if today > mean else 0.0)
    if ratio < RATIO_THRESHOLD and z < Z_THRESHOLD:
        return None
    return {"as_of": str(latest["date"]), "mentions": today, "baseline": mean, "ratio": ratio, "z": z,
            "days": len(baseline)}


class RateLimited(Exception):
    def __init__(self, retry_after: float | None) -> None:
        super().__init__("rate limited")
        self.retry_after = retry_after


class Paused(Exception):
    """A rate-limit pause began while this lookup was waiting for its answer."""


class PluginImpl(Plugin):
    name = "unusual_mentions_detector"
    version = "0.1.0"

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._client = client

    async def on_init(self, context: PluginContext):
        self.context = context
        self.api_key = (os.getenv("ASSETFEED_API_KEY") or "").strip()
        self.flags: deque[dict] = deque(maxlen=200)
        self._fetched_at: dict[str, float] = {}
        self._flagged: set[tuple[str, str]] = set()
        self._inflight: dict[str, asyncio.Task] = {}
        self._backoff_until = 0.0
        self._backoff = BACKOFF_START
        self._days = LOOKBACK_DAYS
        self._said: set[str] = set()
        if not self.api_key:
            context.log("ASSETFEED_API_KEY is not set: unusual mentions detector stays idle (no network calls)")
            return
        context.log("Unusual mentions detector initialized (source: AssetFeed)")

    async def on_bar_close(self, symbol: str, bar: dict):
        # Never block the hook: schedule the lookup and return straight away.
        if not self.api_key:
            return None
        target = classify(symbol)
        if target is None:
            return None
        key = symbol.upper()
        now = time.monotonic()
        if now < self._backoff_until or key in self._inflight:
            return None
        if now - self._fetched_at.get(key, -1e18) < REFRESH_SECONDS:
            return None
        self._fetched_at[key] = now
        task = asyncio.create_task(self.check(key, *target))
        self._inflight[key] = task
        task.add_done_callback(lambda _t, k=key: self._inflight.pop(k, None))
        return None

    async def on_shutdown(self):
        for task in list(self._inflight.values()):
            task.cancel()
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def _get(self, params: dict[str, Any]) -> dict[str, Any] | None:
        if self._client is None:
            self._client = httpx.AsyncClient(base_url=API_BASE, timeout=REQUEST_TIMEOUT)
        days = self._days
        resp = await self._client.get(
            "/get_chart_data", params={**params, "days": days}, headers={"Authorization": f"Bearer {self.api_key}"}
        )
        if resp.status_code == 401:
            self._log_once("AssetFeed rejected the key (HTTP 401): check ASSETFEED_API_KEY")
            return None
        if resp.status_code == 403 and _error_code(resp) == "tier_restricted":
            if days > SHORT_LOOKBACK_DAYS:
                self._days = SHORT_LOOKBACK_DAYS
                self._log_once(
                    f"This AssetFeed key does not allow {days} days of history (HTTP 403): "
                    f"using {SHORT_LOOKBACK_DAYS} days"
                )
                if time.monotonic() < self._backoff_until:
                    raise Paused
                return await self._get(params)
            self._log_once(f"This AssetFeed key does not allow {days} days of history (HTTP 403)")
            return None
        if resp.status_code == 429:
            raise RateLimited(_retry_after(resp))
        if resp.status_code != 200:
            return None
        body = resp.json()
        if not isinstance(body, dict) or not body.get("success"):
            return None
        return body.get("data") or None

    def _log_once(self, message: str) -> None:
        if message not in self._said:
            self._said.add(message)
            self.context.log(message)

    async def check(self, symbol: str, asset_class: str, identifier: str) -> dict | None:
        """Fetch mentions (and the sentiment index when needed) and flag an unusual day."""
        base = {"class": asset_class, "identifier": identifier, "days": LOOKBACK_DAYS}
        try:
            mentions = await self._get({**base, "kind": "mentions"})
            stats = evaluate((mentions or {}).get("series") or [], min(MIN_HISTORY_DAYS, self._days))
            if stats is None or (symbol, stats["as_of"]) in self._flagged:
                self._backoff = BACKOFF_START
                return None
            index = await self._get({**base, "kind": "index"})
        except RateLimited as exc:
            wait = exc.retry_after if exc.retry_after is not None else self._backoff
            self._backoff = min(self._backoff * 2, BACKOFF_MAX)
            self._backoff_until = time.monotonic() + wait
            self._fetched_at.pop(symbol, None)  # retry this symbol after the pause
            self.context.log(f"AssetFeed rate limit hit; pausing lookups for {wait:.0f}s")
            return None
        except Paused:
            self._fetched_at.pop(symbol, None)  # retry this symbol after the pause
            return None
        except (httpx.HTTPError, ValueError) as exc:
            self.context.log(f"AssetFeed lookup for {symbol} failed: {type(exc).__name__}")
            return None
        self._backoff = BACKOFF_START

        index_series = [p for p in (index or {}).get("series") or [] if p.get("value") is not None]
        index_value = float(max(index_series, key=lambda p: str(p.get("date")))["value"]) if index_series else None
        flag = {
            "symbol": symbol,
            "kind": "attention",
            "source": "AssetFeed",
            "as_of": stats["as_of"],
            "mentions": stats["mentions"],
            "baseline": round(stats["baseline"], 1),
            "ratio": round(stats["ratio"], 2) if stats["ratio"] != float("inf") else None,
            "z": round(stats["z"], 2) if stats["z"] != float("inf") else None,
            "sentiment_index": index_value,
            "lean": lean_label(index_value),
        }
        self._flagged.add((symbol, stats["as_of"]))
        self.flags.append(flag)
        multiple = f"{stats['ratio']:.1f}x" if flag["ratio"] is not None else "far above"
        self.context.log(
            f"Attention flag (not a buy/sell call): {symbol} had {stats['mentions']:,.0f} mentions on "
            f"{stats['as_of']} UTC, {multiple} its {stats['days']}-day average of {stats['baseline']:,.0f}; "
            f"{flag['lean']}. Source: AssetFeed, as of {stats['as_of']}."
        )
        return flag


def _error_code(resp: httpx.Response) -> str:
    try:
        return str(resp.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        return ""


def _retry_after(resp: httpx.Response) -> float | None:
    header = resp.headers.get("Retry-After")
    if header:
        try:
            return max(0.0, float(header))
        except ValueError:
            pass
    try:
        resets_at = ((resp.json() or {}).get("error") or {}).get("resets_at")
    except ValueError:
        resets_at = None
    if resets_at:
        try:
            when = datetime.fromisoformat(str(resets_at).replace("Z", "+00:00"))
            return max(0.0, min((when - datetime.now(timezone.utc)).total_seconds(), 24 * 3600.0))
        except ValueError:
            pass
    return None
