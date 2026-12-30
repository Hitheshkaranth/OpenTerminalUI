"""Fetches statements and price, then hands them to the pure metric and scenario builders."""
from __future__ import annotations

from typing import Any

from backend.api.deps import cache_instance, fetch_stock_snapshot_coalesced, get_unified_fetcher
from backend.core.provenance import make_provenance
from backend.underwriting import metrics, scenarios
from backend.underwriting.statements import AnnualStatement, is_financial, load_statements

_STATEMENT_TTL_SECONDS = 24 * 3600
_EDIT_SESSION_SECONDS = 30 * 60


def _positive(value: Any) -> float | None:
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return out if 0 < out < float("inf") else None


def _complete(payload: Any) -> bool:
    """False when part of the provider response failed, so a gap is retried instead of kept for a day."""
    rows = load_statements(payload)
    return bool(rows) and None not in (
        rows[-1].revenue, rows[-1].net_income, rows[-1].total_assets, rows[-1].equity, rows[-1].shares, rows[-1].operating_cash_flow)


async def _financials(symbol: str) -> dict[str, Any]:
    fetcher = await get_unified_fetcher()
    # Annual statements change once a year; scenario edits must not refetch them on every keystroke.
    data = await cache_instance.get_or_fetch(
        cache_instance.build_key("underwriting-financials", symbol, {"v": 2}),
        _STATEMENT_TTL_SECONDS,
        lambda: fetcher.fetch_10yr_financials(symbol),
        cache_if=_complete,
    )
    return data if isinstance(data, dict) else {}


async def _snapshot(symbol: str, *, editing: bool) -> dict[str, Any]:
    """The quote the overview was built with is kept while cases are edited.

    Refetching it would delay every edit by seconds and move the price under the user's comparison.
    """
    key = cache_instance.build_key("underwriting-quote", symbol, {})
    if editing:
        kept = await cache_instance.get(key)
        if kept:
            return kept
    snapshot = await fetch_stock_snapshot_coalesced(symbol)
    if _positive(snapshot.get("current_price")):
        await cache_instance.set(key, snapshot, _EDIT_SESSION_SECONDS)
    return snapshot


async def _load(symbol: str, *, editing: bool = False) -> dict[str, Any]:
    statements = load_statements(await _financials(symbol))
    snapshot = await _snapshot(symbol, editing=editing)
    latest = statements[-1] if statements else None
    price = _positive(snapshot.get("current_price"))
    price_currency = str(snapshot.get("currency") or "").upper() or None
    statement_currency = latest.currency if latest else None
    comparable = bool(price_currency and statement_currency and price_currency == statement_currency)
    market_cap = _positive(snapshot.get("market_cap"))
    market_cap_derived = False
    if market_cap is None and price and latest and latest.shares:
        market_cap, market_cap_derived = price * latest.shares, True
    return {
        "statements": statements,
        "price": price,
        "price_currency": price_currency,
        "statement_currency": statement_currency,
        "comparable": comparable,
        "market_cap": market_cap,
        "market_cap_derived": market_cap_derived,
        "beta": snapshot.get("beta"),
        "financial": is_financial(statements, snapshot.get("sector"), snapshot.get("industry")),
    }


def _notes(ctx: dict[str, Any], latest: AnnualStatement) -> list[str]:
    notes = []
    if latest.substitutions:
        used = ", ".join(f"{k.replace('_', ' ')} from {v}" for k, v in sorted(latest.substitutions.items()))
        notes.append(f"Some figures use the closest available line: {used}.")
    if ctx["market_cap_derived"]:
        notes.append("Market cap is price times period-end shares; the provider did not supply one.")
    if ctx["price"] and not ctx["comparable"]:
        notes.append(
            f"Statements are in {ctx['statement_currency'] or 'an unknown currency'} but the price is in "
            f"{ctx['price_currency'] or 'an unknown currency'}; price comparisons are switched off."
        )
    if len(ctx["statements"]) < 5:
        notes.append(f"Only {len(ctx['statements'])} fiscal years are available, too few to judge a long-term advantage.")
    return notes


async def build_overview(symbol: str) -> dict[str, Any]:
    symbol = symbol.strip().upper()
    ctx = await _load(symbol)
    statements, financial = ctx["statements"], ctx["financial"]
    out: dict[str, Any] = {
        "symbol": symbol,
        "price": ctx["price"],
        "price_currency": ctx["price_currency"],
        "statement_currency": ctx["statement_currency"],
        "market_cap": ctx["market_cap"],
        "fiscal_end": None,
        "periods": [],
        "financial": financial,
        "sections": [],
        "checks": None,
        "cash_use": [],
        "flags": [],
        "assumptions": None,
        "valuation": None,
        "valuation_unavailable_reason": None,
        "notes": [],
    }
    if not statements:
        out["valuation_unavailable_reason"] = "No annual statements are available from the data provider."
        out["provenance"] = make_provenance("none", "unavailable")
        return out

    latest = statements[-1]
    out.update(metrics.build_metrics(
        statements, market_cap=ctx["market_cap"] if ctx["comparable"] else None, financial=financial))
    out["fiscal_end"] = latest.fiscal_end
    out["periods"] = [s.fiscal_end for s in statements]
    out["notes"] = _notes(ctx, latest)
    out["provenance"] = make_provenance(latest.source, "delayed", as_of=latest.fiscal_end, note="Annual statements")

    assumptions = scenarios.default_assumptions(
        statements, currency=ctx["statement_currency"], beta=ctx["beta"], financial=financial)
    if assumptions is None:
        out["valuation_unavailable_reason"] = (
            "The latest statements lack the positive earnings, share count or capital figures a valuation needs.")
        return out
    out["assumptions"] = assumptions
    try:
        out["valuation"] = scenarios.value(
            statements, assumptions, price=ctx["price"] if ctx["comparable"] else None, financial=financial)
    except ValueError as exc:
        out["valuation_unavailable_reason"] = str(exc)
    return out


async def value_with(symbol: str, assumptions: dict[str, Any]) -> dict[str, Any]:
    ctx = await _load(symbol.strip().upper(), editing=True)
    if not ctx["statements"]:
        raise ValueError("No annual statements are available from the data provider.")
    return scenarios.value(
        ctx["statements"], assumptions, price=ctx["price"] if ctx["comparable"] else None, financial=ctx["financial"])
