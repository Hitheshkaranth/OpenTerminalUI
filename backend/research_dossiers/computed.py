"""Turns underwriting metrics into labelled observations for dossiers that saved a valuation case.

Provider clients are bound to the application's event loop, so fetch only from there and hand
the result to any worker thread; never call ``fetch_observations`` through ``asyncio.run``.
"""
from __future__ import annotations

import asyncio
import logging
import math
from datetime import datetime, timedelta, timezone

from backend.research_dossiers.conditions import metric_key, period_key
from backend.research_dossiers.schemas import Evidence
from backend.underwriting import service as underwriting

logger = logging.getLogger(__name__)

UNITS = {"fraction": ("%", 100), "multiple": ("x", 1), "score": ("score", 1)}
# Contract keys with a comparable unit; the owner earnings range is a currency amount and is not monitored.
METRIC_KEYS = frozenset({
    "roic", "roic_ex_cash", "incremental_roic_3y", "gross_profit_to_assets", "operating_margin", "capital_turnover", "roe",
    "fcf_conversion", "accruals_to_assets", "capex_to_depreciation", "beneish_m",
    "net_debt_to_ebitda", "interest_cover", "altman_z", "current_ratio",
    "revenue_cagr_3y", "asset_growth", "share_change_3y", "payout_to_fcf", "fcf_yield"})
RELEASE_LAG = timedelta(days=120)  # same estimate as pit_fundamentals_service for annual statements
REFRESH_AFTER = timedelta(hours=24)
RETRY_AFTER = timedelta(hours=1)
_recent: dict[str, tuple[datetime, list[dict]]] = {}


def wanted_metrics(payload: dict) -> set[str]:
    """Metrics this dossier asked to have monitored from computed figures."""
    if not payload.get("monitoring_enabled") or not payload.get("valuation_case"):
        return set()
    return {metric_key(c["metric"]) for c in payload.get("thesis_conditions", []) if c.get("enabled", True)} & METRIC_KEYS


def observations(overview: dict, observed_at: datetime) -> list[dict]:
    # Without the snapshot, bank detection and market-cap metrics are unreliable: treat it as a failed fetch.
    if overview.get("price") is None:
        return []
    items = []
    for section in overview.get("sections", []):
        for metric in section["metrics"]:
            key, value, period = metric["key"], metric["value"], metric["period"]
            if (key not in METRIC_KEYS or metric["status"] not in ("ok", "partial") or value is None
                    or not math.isfinite(value) or metric["unit"] not in UNITS or not metric["formula"]
                    or (period_key(period) or ("",))[0] != "calendar_end"):
                continue
            unit, scale = UNITS[metric["unit"]]
            released = min(datetime.fromisoformat(period).replace(tzinfo=timezone.utc) + RELEASE_LAG, observed_at)
            items.append(Evidence(
                id=f"computed:{key}:{period}", origin="computed", metric=key, period=period, unit=unit,
                value=round(value * scale, 8),  # 0.29 * 100 must not land just below a 29% threshold
                formula=metric["formula"], published_at=released, observed_at=observed_at,
                claim=f"{metric['label']} computed for the fiscal year ended {period}. The release date is estimated "
                      "(year end plus 120 days, no later than the observation); the provider does not supply it.",
                source_title=f"Computed from {metric['source']} annual statements (release date estimated)",
            ).model_dump(mode="json"))
    return items


async def fetch_observations(symbol: str) -> list[dict]:
    """Fetch now. Empty on provider failure, so earlier observations stay as they were."""
    observed_at = datetime.now(timezone.utc)
    try:
        items = observations(await asyncio.wait_for(underwriting.build_overview(symbol), timeout=60), observed_at)
    except Exception:
        logger.warning("Computed observations unavailable for %s", symbol, exc_info=True)
        items = []
    _recent[symbol] = (observed_at, items)
    return items


async def recent_observations(symbols: set[str]) -> dict[str, list[dict]]:
    """Per-symbol observations for the scheduler, refetched daily (hourly after a failure)."""
    for symbol in set(_recent) - symbols:
        del _recent[symbol]
    out = {}
    for symbol in sorted(symbols):
        fetched_at, items = _recent.get(symbol, (None, []))
        if fetched_at is None or datetime.now(timezone.utc) - fetched_at >= (REFRESH_AFTER if items else RETRY_AFTER):
            items = await fetch_observations(symbol)
        out[symbol] = items
    return out
