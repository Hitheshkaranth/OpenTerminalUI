from __future__ import annotations

import asyncio
from typing import Any, Awaitable, Callable

from fastapi import APIRouter

from backend.fno.services.iv_engine import get_iv_engine
from backend.fno.services.pcr_tracker import get_pcr_tracker
from backend.fno.services.option_chain_fetcher import get_option_chain_fetcher

router = APIRouter()

HEATMAP_SYMBOL_LIMIT = 20
# Fetch a few symbols at once; NSE calls stay rate-limited inside the session.
HEATMAP_CONCURRENCY = 4
# Answer within this budget even on a cold cache (the client times out at 30 s).
# Symbols still loading are returned as pending and keep warming the cache in
# the background, so the next poll fills them in.
HEATMAP_RESPONSE_BUDGET_SECONDS = 18.0

# Strong references to background warm-ups that outlived a response.
_background: set[asyncio.Future] = set()


async def _gather_within_budget(
    symbols: list[str],
    fetch: Callable[[str], Awaitable[dict[str, Any]]],
    budget_seconds: float,
) -> dict[str, dict[str, Any] | None]:
    """Run fetch(symbol) for every symbol concurrently; None marks still-pending ones."""
    semaphore = asyncio.Semaphore(HEATMAP_CONCURRENCY)

    async def _one(symbol: str) -> dict[str, Any]:
        async with semaphore:
            try:
                result = await fetch(symbol)
            except Exception:
                return {}
            return result if isinstance(result, dict) else {}

    tasks = {symbol: asyncio.ensure_future(_one(symbol)) for symbol in symbols}
    if tasks:
        await asyncio.wait(tasks.values(), timeout=budget_seconds)
    out: dict[str, dict[str, Any] | None] = {}
    for symbol, task in tasks.items():
        if task.done():
            out[symbol] = task.result()
        else:
            _background.add(task)
            task.add_done_callback(_background.discard)
            out[symbol] = None
    return out


@router.get("/fno/heatmap/oi")
async def heatmap_oi() -> dict[str, Any]:
    tracker = get_pcr_tracker()
    fetcher = get_option_chain_fetcher()
    symbols = list(tracker.snapshot_universe()[:HEATMAP_SYMBOL_LIMIT])
    chains = await _gather_within_budget(
        symbols,
        lambda symbol: fetcher.get_option_chain(symbol, strike_range=20),
        HEATMAP_RESPONSE_BUDGET_SECONDS,
    )
    rows: list[dict[str, Any]] = []
    for symbol in symbols:
        chain = chains.get(symbol)
        pending = chain is None
        totals = (chain or {}).get("totals")
        totals = totals if isinstance(totals, dict) else {}
        ce_oi = float(totals.get("ce_oi_total") or 0)
        pe_oi = float(totals.get("pe_oi_total") or 0)
        available = ce_oi + pe_oi > 0
        # A failed/empty fetch is "no data" (nulls), never a real 0 OI / 0 PCR reading.
        rows.append(
            {
                "symbol": symbol,
                "available": available,
                "pending": pending,
                "ce_oi_total": ce_oi if available else None,
                "pe_oi_total": pe_oi if available else None,
                "pcr_oi": totals.get("pcr_oi") if available else None,
            }
        )
    rows.sort(key=lambda x: float(x.get("ce_oi_total") or 0) + float(x.get("pe_oi_total") or 0), reverse=True)
    return {"universe": "NSE", "items": rows, "partial": any(r["pending"] for r in rows)}


@router.get("/fno/heatmap/iv")
async def heatmap_iv() -> dict[str, Any]:
    tracker = get_pcr_tracker()
    iv_engine = get_iv_engine()
    symbols = list(tracker.snapshot_universe()[:HEATMAP_SYMBOL_LIMIT])
    ivs = await _gather_within_budget(symbols, iv_engine.get_iv_data, HEATMAP_RESPONSE_BUDGET_SECONDS)
    rows: list[dict[str, Any]] = []
    for symbol in symbols:
        iv = ivs.get(symbol)
        pending = iv is None
        iv = iv or {}
        atm_iv = float(iv.get("atm_iv") or 0.0)
        available = atm_iv > 0
        rows.append(
            {
                "symbol": symbol,
                "available": available,
                "pending": pending,
                "atm_iv": atm_iv if available else None,
                "iv_rank": iv.get("iv_rank") if available else None,
            }
        )
    rows.sort(key=lambda x: float(x.get("atm_iv") or 0.0), reverse=True)
    return {"universe": "NSE", "items": rows, "partial": any(r["pending"] for r in rows)}
