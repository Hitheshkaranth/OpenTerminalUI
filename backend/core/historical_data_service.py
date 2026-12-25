from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from datetime import datetime, timezone
from datetime import timedelta
import math
import os
from pathlib import Path
import random
from typing import Protocol

import pandas as pd
import requests
import yfinance as yf

from backend.core.symbols import Symbol, normalize_symbol

_YF_CACHE_DIR = Path(__file__).resolve().parents[2] / ".yf_cache"
_YF_CACHE_DIR.mkdir(parents=True, exist_ok=True)
_HTTP = requests.Session()
_HTTP.trust_env = False
if os.getenv("LTS_DISABLE_PROXY", "1") == "1":
    for proxy_key in ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]:
        os.environ.pop(proxy_key, None)
    os.environ["NO_PROXY"] = "*"
    os.environ["no_proxy"] = "*"
try:
    yf.set_tz_cache_location(str(_YF_CACHE_DIR))
except Exception:
    pass


@dataclass(frozen=True)
class OhlcvBar:
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: int


class HistoricalDataProvider(Protocol):
    def get_daily_ohlcv(self, symbol: Symbol, start: str, end: str) -> list[OhlcvBar]:
        ...

    def get_intraday_ohlcv(self, symbol: Symbol, start: str, end: str, interval: str) -> list[OhlcvBar]:
        ...


class YahooHistoricalDataProvider:
    def get_daily_ohlcv(self, symbol: Symbol, start: str, end: str) -> list[OhlcvBar]:
        frame = pd.DataFrame()
        # Prefer direct chart endpoint first; this avoids yfinance parser/cache edge cases.
        try:
            frame = self._fetch_history_chart_api(symbol.provider_symbol, start, end, "1d")
        except Exception:
            frame = pd.DataFrame()

        if frame.empty:
            frame = yf.download(
                symbol.provider_symbol,
                start=start,
                end=end,
                auto_adjust=False,
                progress=False,
            )
        if frame.empty:
            return []
        if isinstance(frame.columns, pd.MultiIndex):
            # yf can return a single-symbol multi-index frame in some versions
            frame.columns = frame.columns.get_level_values(0)
        rows: list[OhlcvBar] = []
        for idx, row in frame.iterrows():
            rows.append(
                OhlcvBar(
                    date=idx.strftime("%Y-%m-%d %H:%M:%S"),
                    open=float(row.get("Open", 0.0)),
                    high=float(row.get("High", 0.0)),
                    low=float(row.get("Low", 0.0)),
                    close=float(row.get("Close", 0.0)),
                    volume=int(row.get("Volume", 0) or 0),
                )
            )
        return rows

    def get_intraday_ohlcv(self, symbol: Symbol, start: str, end: str, interval: str) -> list[OhlcvBar]:
        frame = pd.DataFrame()
        try:
            frame = self._fetch_history_chart_api(symbol.provider_symbol, start, end, interval)
        except Exception:
            pass
        if frame.empty:
            # Fallback to yf download
            try:
                frame = yf.download(
                    symbol.provider_symbol,
                    start=start,
                    end=end,
                    interval=interval,
                    auto_adjust=False,
                    progress=False,
                )
            except Exception:
                pass

        if frame.empty:
            return []
        if isinstance(frame.columns, pd.MultiIndex):
            frame.columns = frame.columns.get_level_values(0)

        rows: list[OhlcvBar] = []
        for idx, row in frame.iterrows():
            rows.append(
                OhlcvBar(
                    date=idx.strftime("%Y-%m-%d %H:%M:%S"),
                    open=float(row.get("Open", 0.0)),
                    high=float(row.get("High", 0.0)),
                    low=float(row.get("Low", 0.0)),
                    close=float(row.get("Close", 0.0)),
                    volume=int(row.get("Volume", 0) or 0),
                )
            )
        return rows

    def _fetch_history_chart_api(self, provider_symbol: str, start: str, end: str, interval: str = "1d") -> pd.DataFrame:
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{provider_symbol}"
        start_ts = int(datetime.fromisoformat(start).replace(tzinfo=timezone.utc).timestamp())
        end_ts = int(datetime.fromisoformat(end).replace(tzinfo=timezone.utc).timestamp()) + 86399
        params = {"period1": start_ts, "period2": end_ts, "interval": interval, "events": "div,splits"}
        headers = {"User-Agent": "Mozilla/5.0", "Accept": "application/json,text/plain,*/*"}
        response = _HTTP.get(url, params=params, headers=headers, timeout=8)
        response.raise_for_status()
        payload = response.json()
        chart = (payload.get("chart") or {}).get("result") or []
        if not chart:
            return pd.DataFrame()
        node = chart[0]
        ts = node.get("timestamp") or []
        quote = (((node.get("indicators") or {}).get("quote") or [{}])[0]) or {}
        if not ts:
            return pd.DataFrame()
        df = pd.DataFrame(
            {
                "Open": quote.get("open") or [],
                "High": quote.get("high") or [],
                "Low": quote.get("low") or [],
                "Close": quote.get("close") or [],
                "Volume": quote.get("volume") or [],
            }
        )
        if df.empty:
            return pd.DataFrame()
        dt_index = [datetime.fromtimestamp(int(x), tz=timezone.utc) for x in ts[: len(df)]]
        df = df.iloc[: len(dt_index)].copy()
        df.index = pd.DatetimeIndex(dt_index)
        return df.dropna(how="all")


class HistoricalDataService:
    def __init__(self, provider: HistoricalDataProvider | None = None) -> None:
        self._provider = provider or YahooHistoricalDataProvider()

    def fetch_daily_ohlcv(
        self,
        raw_symbol: str,
        market: str = "NSE",
        start: str | None = None,
        end: str | None = None,
        limit: int = 500,
        allow_synthetic: bool = True,
    ) -> tuple[Symbol, list[OhlcvBar]]:
        """Daily bars from the provider.

        When the provider has nothing and ``allow_synthetic`` is true, a
        deterministic synthetic series is returned instead (legacy behaviour for
        demo/offline callers). Callers that compute user-facing results, such as
        backtests, must pass ``allow_synthetic=False`` and handle an empty list.
        """
        symbol = normalize_symbol(raw_symbol, market)
        end_val = end or date.today().isoformat()
        start_val = start or "2000-01-01"
        bars = self._provider.get_daily_ohlcv(symbol, start=start_val, end=end_val)
        if not bars and allow_synthetic:
            bars = _synthetic_ohlcv(symbol.canonical, start_val, end_val)
        if limit > 0:
            bars = bars[-limit:]
        return symbol, bars

    def fetch_intraday_ohlcv(
        self,
        raw_symbol: str,
        timeframe: str,
        market: str = "NSE",
        start: str | None = None,
        end: str | None = None,
        limit: int = 0,
        allow_synthetic: bool = True,
    ) -> tuple[Symbol, list[OhlcvBar]]:
        symbol = normalize_symbol(raw_symbol, market)
        end_val = end or date.today().isoformat()
        start_val = start or (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
        start_val = clamp_intraday_start(start_val, end_val, timeframe)

        try:
            bars = self._provider.get_intraday_ohlcv(symbol, start=start_val, end=end_val, interval=timeframe)
        except Exception:
            bars = []
        # Yahoo's intraday endpoint can return bars past period2; keep the
        # requested calendar window only.
        lo, hi = str(start_val)[:10], str(end_val)[:10]
        bars = [b for b in bars if lo <= str(b.date)[:10] <= hi]

        if not bars and allow_synthetic:
            # Fallback to synthetic intraday
            bars = _synthetic_intraday_ohlcv(symbol.canonical, start_val, end_val, timeframe, market)

        if limit > 0:
            bars = bars[-limit:]
        return symbol, bars


# Yahoo only serves intraday bars for a limited look-back window; a request that
# starts earlier is rejected outright, so clamp the start into the window.
_INTRADAY_MAX_LOOKBACK_DAYS = {"1m": 7, "2m": 59, "5m": 59, "15m": 59, "30m": 59, "60m": 729, "1h": 729, "90m": 59}


def clamp_intraday_start(start: str, end: str, timeframe: str) -> str:
    max_days = _INTRADAY_MAX_LOOKBACK_DAYS.get(str(timeframe).strip().lower())
    if not max_days:
        return start
    try:
        start_d = datetime.fromisoformat(str(start)[:10]).date()
        end_d = datetime.fromisoformat(str(end)[:10]).date()
    except ValueError:
        return start
    # The window is measured from today, not from the requested end date.
    earliest = max(date.today(), end_d) - timedelta(days=max_days)
    earliest = min(earliest, end_d)
    if start_d < earliest:
        return earliest.isoformat()
    return start


def _synthetic_intraday_ohlcv(symbol: str, start: str, end: str, timeframe: str, market: str) -> list[OhlcvBar]:
    start_dt = datetime.fromisoformat(start)
    if start_dt.tzinfo is None:
        start_dt = start_dt.replace(tzinfo=timezone.utc)

    try:
        end_dt = datetime.fromisoformat(end)
    except Exception:
        end_dt = datetime.now(timezone.utc)
    if end_dt.tzinfo is None:
        end_dt = end_dt.replace(tzinfo=timezone.utc)

    if end_dt < start_dt:
        return []

    tf_map = {"1m": 1, "5m": 5, "15m": 15, "1h": 60}
    minutes = tf_map.get(timeframe, 1)

    # Session hours
    if market == "US":
        start_hr, start_min = 9, 30
        end_hr, end_min = 16, 0
    else:
        # NSE
        start_hr, start_min = 9, 15
        end_hr, end_min = 15, 30

    seed = abs(hash(f"{symbol}:{start}:{end}:{timeframe}")) % (2**32)
    rng = random.Random(seed)
    base = 100.0 + rng.uniform(-20.0, 20.0)
    out: list[OhlcvBar] = []
    px = base

    curr = start_dt
    while curr <= end_dt:
        if curr.weekday() < 5:
            # Only generate within market hours
            curr_time = curr.time()
            if (curr_time.hour > start_hr or (curr_time.hour == start_hr and curr_time.minute >= start_min)) and \
               (curr_time.hour < end_hr or (curr_time.hour == end_hr and curr_time.minute <= end_min)):

                drift = 0.05 * math.sin(len(out) / 50.0) + rng.uniform(-0.3, 0.3)
                open_px = max(1.0, px)
                close_px = max(1.0, open_px + drift)
                high_px = max(open_px, close_px) + abs(rng.uniform(0.01, 0.2))
                low_px = max(0.5, min(open_px, close_px) - abs(rng.uniform(0.01, 0.2)))
                vol = int(max(100, 10_000 + rng.uniform(-5_000, 5_000)))

                out.append(
                    OhlcvBar(
                        date=curr.strftime("%Y-%m-%d %H:%M:%S"),
                        open=float(open_px),
                        high=float(high_px),
                        low=float(low_px),
                        close=float(close_px),
                        volume=vol,
                    )
                )
                px = close_px
        curr += timedelta(minutes=minutes)
        if len(out) > 100_000:  # Safety limit
            break
    return out


def _synthetic_ohlcv(symbol: str, start: str, end: str) -> list[OhlcvBar]:
    start_dt = datetime.fromisoformat(start).date()
    end_dt = datetime.fromisoformat(end).date()
    if end_dt < start_dt:
        return []
    days = max((end_dt - start_dt).days + 1, 20)
    points = min(days, 1500)
    seed = abs(hash(f"{symbol}:{start}:{end}")) % (2**32)
    rng = random.Random(seed)
    base = 100.0 + rng.uniform(-20.0, 20.0)
    out: list[OhlcvBar] = []
    px = base
    for i in range(points):
        d = start_dt + timedelta(days=i)
        if d > end_dt:
            break
        # Skip weekends for daily market bars.
        if d.weekday() >= 5:
            continue
        drift = 0.15 * math.sin(i / 17.0) + rng.uniform(-1.2, 1.2)
        open_px = max(1.0, px)
        close_px = max(1.0, open_px + drift)
        high_px = max(open_px, close_px) + abs(rng.uniform(0.1, 1.4))
        low_px = max(0.5, min(open_px, close_px) - abs(rng.uniform(0.1, 1.4)))
        vol = int(max(1_000, 1_000_000 + rng.uniform(-300_000, 300_000)))
        out.append(
            OhlcvBar(
                date=d.isoformat(),
                open=float(open_px),
                high=float(high_px),
                low=float(low_px),
                close=float(close_px),
                volume=vol,
            )
        )
        px = close_px
    return out


_historical_data_service = HistoricalDataService()


def get_historical_data_service() -> HistoricalDataService:
    return _historical_data_service
