from __future__ import annotations

import asyncio
import math
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException, Query

from backend.api.deps import fetch_stock_snapshot_coalesced, get_unified_fetcher
from backend.core.fundamental_scores import cagr, currency_mismatch, statement_years_back
from backend.core.models import DcfRequest, DcfResponse
from backend.core.valuation import DcfInputs, DcfStage, multi_stage_fcff_dcf
from backend.underwriting.rates import default_rates
from backend.underwriting.statements import is_financial, load_statements

router = APIRouter()

_AUTO_YEARS = 5
_MAX_AUTO_GROWTH = 0.15


def _implied_shares(snapshot: dict[str, Any]) -> float | None:
    market_cap = _to_float(snapshot.get("market_cap"))
    price = _to_float(snapshot.get("current_price"))
    return market_cap / price if market_cap and price and market_cap > 0 and price > 0 else None


def _run_dcf(
    *, base_fcf: float, growth_rate: float, discount_rate: float, terminal_growth: float,
    net_debt: float, years: int, shares: float | None, currency: str | None,
) -> DcfResponse:
    result = multi_stage_fcff_dcf(
        DcfInputs(
            base_fcf=base_fcf,
            stages=[DcfStage(years=years, growth_rate=growth_rate, discount_rate=discount_rate)],
            terminal_growth=terminal_growth,
            net_debt=net_debt,
            shares_outstanding=shares,
        )
    )
    per_share = result["per_share_value"]
    return DcfResponse(
        enterprise_value=float(result["enterprise_value"]),
        equity_value=float(result["equity_value"]),
        per_share_value=float(per_share) if per_share is not None else None,
        terminal_value=float(result["terminal_value"]),
        projection=result["projection_df"].to_dict(orient="records"),
        currency=currency,
        unavailable_reason=None if per_share is not None else "The share count is unknown, so there is no value per share.",
        assumptions={
            "base_fcf": base_fcf, "growth_rate": growth_rate, "discount_rate": discount_rate,
            "terminal_growth": terminal_growth, "net_debt": net_debt, "years": years,
        },
    )


@router.get("/valuation/{ticker}/dcf", response_model=DcfResponse)
async def auto_dcf(ticker: str, auto: bool = Query(default=True)) -> DcfResponse:
    if not auto:
        raise HTTPException(status_code=400, detail="Use POST /valuation/{ticker}/dcf for custom inputs")

    snapshot = await fetch_stock_snapshot_coalesced(ticker)
    fetcher = await get_unified_fetcher()
    statements = load_statements(await fetcher.fetch_10yr_financials(ticker))
    latest = statements[-1] if statements else None
    currency = latest.currency if latest else None

    def unavailable(reason: str) -> DcfResponse:
        return DcfResponse(currency=currency, unavailable_reason=reason)

    if latest is None:
        return unavailable("No annual statements are available from the data provider.")
    if is_financial(statements, snapshot.get("sector"), snapshot.get("industry")):
        return unavailable("A free cash flow valuation does not apply to banks and insurers.")
    mismatch = currency_mismatch(snapshot.get("currency"), currency)
    if mismatch:
        return unavailable(f"{mismatch}.")

    start = statement_years_back(statements, 3)
    growth_pct = cagr(start.revenue if start else None, latest.revenue, 3)
    shares = latest.shares or _implied_shares(snapshot)
    absent = [label for label, value in (
        ("free cash flow", latest.free_cash_flow),
        ("total debt", latest.total_debt),
        ("cash", latest.cash),
        ("share count", shares),
        ("3-year revenue growth", growth_pct),
    ) if value is None]
    if absent:
        return unavailable(f"Missing from the latest statements: {', '.join(absent)}.")
    if latest.free_cash_flow <= 0:
        return unavailable("Free cash flow in the latest fiscal year was not positive.")

    discount_rate, terminal_growth = default_rates(currency or snapshot.get("currency"), snapshot.get("beta"))
    return _run_dcf(
        base_fcf=latest.free_cash_flow,
        growth_rate=min(max(growth_pct / 100.0, 0.0), _MAX_AUTO_GROWTH),
        discount_rate=discount_rate,
        terminal_growth=terminal_growth,
        net_debt=latest.total_debt - latest.cash,
        years=_AUTO_YEARS,
        shares=shares,
        currency=currency or snapshot.get("currency"),
    )


@router.post("/valuation/{ticker}/dcf", response_model=DcfResponse)
async def custom_dcf(ticker: str, req: DcfRequest) -> DcfResponse:
    if req.discount_rate <= req.terminal_growth:
        raise HTTPException(status_code=422, detail="Discount rate must be greater than terminal growth")
    shares, currency = req.shares_outstanding, None
    if shares is None:
        snapshot = await fetch_stock_snapshot_coalesced(ticker)
        shares, currency = _implied_shares(snapshot), snapshot.get("currency")
    return _run_dcf(
        base_fcf=req.base_fcf,
        growth_rate=req.growth_rate,
        discount_rate=req.discount_rate,
        terminal_growth=req.terminal_growth,
        net_debt=req.net_debt,
        years=req.years,
        shares=shares,
        currency=currency,
    )


# GET /valuation/{ticker}/reverse-dcf is served by backend/valuation/routes.py (implied growth, history,
# verdict, sensitivity). The older handler registered here first and shadowed it, returning only
# {ticker, implied_growth_pct} — derived from net income with an invented 8% fallback margin.


def _to_float(value: Any) -> float | None:
    if value in (None, "", "-", "NA", "N/A"):
        return None
    try:
        out = float(value)
        return out if math.isfinite(out) else None
    except (TypeError, ValueError):
        return None

def _extract_peer_symbols(raw: Any, ticker: str) -> list[str]:
    # Extract symbols from FMP peers response
    out: list[str] = []
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str):
                sym = item.split(".")[0].strip().upper()
                if sym: out.append(sym)
            elif isinstance(item, dict):
                sym = str(item.get("symbol") or item.get("ticker") or "").split(".")[0].strip().upper()
                if sym: out.append(sym)

    # Dedupe
    uniq = []
    seen = set()
    for s in [ticker.upper(), *out]:
        if s and s not in seen:
            seen.add(s)
            uniq.append(s)
    return uniq[:12]

@router.get("/valuation/{ticker}/relative")
async def relative_valuation(ticker: str) -> dict[str, Any]:
    symbol = ticker.strip().upper()
    unified = await get_unified_fetcher()

    peer_raw = []
    try:
        peer_raw = await unified.fmp.get_peers(symbol)
    except Exception:
        pass

    symbols = _extract_peer_symbols(peer_raw, symbol)
    snapshots = await asyncio.gather(*(fetch_stock_snapshot_coalesced(s) for s in symbols), return_exceptions=True)

    known = {s: snap for s, snap in zip(symbols, snapshots) if isinstance(snap, dict)}
    pes = {s: _to_float(snap.get("pe")) for s, snap in known.items()}
    price = _to_float(known.get(symbol, {}).get("current_price"))
    target_pe = pes.pop(symbol, None)
    peer_pes = [pe for pe in pes.values() if pe is not None and pe > 0]

    fair = upside_pct = reason = None
    if not price or price <= 0:
        reason = "The current price is unavailable."
    elif target_pe is None or target_pe <= 0:
        reason = "The company has no positive P/E ratio."
    elif not peer_pes:
        # Against itself a company is always worth its own price, which says nothing.
        reason = "No peers with a positive P/E ratio were found."
    else:
        fair = float(pd.Series(peer_pes).median()) / target_pe * price
        upside_pct = (fair - price) / price * 100.0

    return {
        "ticker": symbol,
        "current_price": price,
        "methods": {"PE_relative": fair},
        "blended_fair_value": fair,
        "upside_pct": upside_pct,
        "unavailable_reason": reason,
    }

@router.get("/valuation/{ticker}/ddm")
async def ddm(ticker: str) -> dict[str, Any]:
    return {"ticker": ticker.upper(), "warning": "DDM endpoint pending"}
