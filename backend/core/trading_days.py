"""Which trading day a daily bar belongs to."""

from __future__ import annotations

from typing import Any
from zoneinfo import ZoneInfo

import pandas as pd

# Daily bars carry the time the market opened. These markets open before midnight UTC for part
# or all of the year, so their bars fall on the previous day in UTC.
_ZONE_BY_SUFFIX = {".AX": "Australia/Sydney", ".NZ": "Pacific/Auckland", "=X": "Europe/London"}


def _exchange_zone(symbol: str, payload: Any) -> ZoneInfo:
    """The zone Yahoo names in the payload. Adapters leave it out, so then the symbol's suffix decides."""
    name = None
    if isinstance(payload, dict):
        result = (payload.get("chart") or {}).get("result")
        if isinstance(result, list) and result and isinstance(result[0], dict):
            name = (result[0].get("meta") or {}).get("exchangeTimezoneName")
    if not name:
        name = next((zone for suffix, zone in _ZONE_BY_SUFFIX.items() if symbol.upper().endswith(suffix)), "UTC")
    try:
        return ZoneInfo(name)
    except (KeyError, ValueError):
        return ZoneInfo("UTC")


def closes_by_trading_day(close: pd.Series, symbol: str, payload: Any = None) -> pd.Series:
    """The last close of each trading day. A zero or negative close means "no price"."""
    close = pd.to_numeric(close, errors="coerce")
    close = close[close > 0]
    if close.empty:
        return pd.Series(dtype=float)
    days = close.index.tz_convert(_exchange_zone(symbol, payload)).tz_localize(None).normalize()
    return close.groupby(days).last()
