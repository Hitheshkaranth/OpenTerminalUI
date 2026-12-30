from __future__ import annotations

import math
from typing import Any

from fastapi import APIRouter, HTTPException

from backend.api.deps import fetch_stock_snapshot_coalesced, get_unified_fetcher
from backend.equity.services.shareholding import ShareholdingService
from backend.core.fundamental_scores import (
    altman_z_score,
    cagr,
    cash_conversion_cycle,
    currency_mismatch,
    dupont_analysis,
    fcf_yield,
    graham_number,
    magic_formula_rank,
    peg_ratio,
    piotroski_f_score,
    return_on_invested_capital,
    statement_years_back,
)
from backend.underwriting.statements import AnnualStatement, is_financial, load_statements

router = APIRouter()
_shareholding_service = ShareholdingService()


@router.get("/stocks/{ticker}/snapshot-v2")
async def snapshot_v2(ticker: str) -> dict:
    if not ticker.strip():
        raise HTTPException(status_code=400, detail="Ticker is required")
    return await fetch_stock_snapshot_coalesced(ticker.strip().upper())


@router.get("/stocks/{ticker}/fundamentals/10yr")
async def fundamentals_10yr(ticker: str) -> dict:
    fetcher = await get_unified_fetcher()
    if not ticker.strip():
        raise HTTPException(status_code=400, detail="Ticker is required")
    return await fetcher.fetch_10yr_financials(ticker.strip().upper())


@router.get("/stocks/{ticker}/shareholding")
async def shareholding(ticker: str) -> dict:
    fetcher = await get_unified_fetcher()
    symbol = ticker.strip().upper()
    if not symbol:
        raise HTTPException(status_code=400, detail="Ticker is required")
    try:
        return await fetcher.fetch_shareholding(symbol)
    except Exception as exc:
        return {
            "ticker": symbol,
            "history": [],
            "raw": {},
            "warning": f"Shareholding unavailable: {exc}",
        }


@router.get("/stocks/{ticker}/corporate-actions")
async def corporate_actions(ticker: str) -> dict:
    symbol = ticker.strip().upper()
    fetcher = await get_unified_fetcher()
    try:
        return await fetcher.fetch_corporate_actions(symbol)
    except Exception as exc:
        # Upstream (e.g. NSE) can return 403/timeout; degrade gracefully instead of 500.
        return {
            "ticker": symbol,
            "corporate_actions": [],
            "raw": {},
            "warning": f"Corporate actions unavailable: {exc}",
        }


@router.get("/stocks/{ticker}/analyst-consensus")
async def analyst_consensus(ticker: str) -> dict:
    fetcher = await get_unified_fetcher()
    symbol = ticker.strip().upper()
    # fetch_analyst_consensus returns Finnhub's recommendation-trends list;
    # wrap it so the response is a dict (the declared/expected response shape).
    trends = await fetcher.fetch_analyst_consensus(symbol)
    return {
        "ticker": symbol,
        "recommendation_trends": trends if isinstance(trends, list) else [],
    }


def _normalize_symbol(symbol: str) -> str:
    return symbol.strip().upper()


async def _finnhub_insiders_with_fallback(fetcher: Any, symbol: str, limit: int = 20) -> list[dict[str, Any]]:
    raw = _normalize_symbol(symbol)
    rows: Any = {}
    try:
        rows = await fetcher.finnhub._get("/stock/insider-transactions", {"symbol": raw, "limit": limit})
    except Exception:
        rows = {}
    if not rows:
        try:
            rows = await fetcher.finnhub.get_insider_transactions(raw, limit=limit)
        except Exception:
            rows = {}
    if isinstance(rows, dict):
        data = rows.get("data")
        return [r for r in data if isinstance(r, dict)] if isinstance(data, list) else []
    if isinstance(rows, list):
        return [r for r in rows if isinstance(r, dict)]
    return []


@router.get("/stocks/{ticker}/ownership")
async def ownership_adapter(ticker: str, limit: int = 25) -> dict[str, Any]:
    symbol = _normalize_symbol(ticker)
    if not symbol:
        raise HTTPException(status_code=400, detail="Ticker is required")
    fetcher = await get_unified_fetcher()

    shareholding = {}
    try:
        pattern = await _shareholding_service.get_shareholding(symbol)
        shareholding = pattern.model_dump() if hasattr(pattern, "model_dump") else pattern.dict()
    except Exception as exc:
        shareholding = {"symbol": symbol, "warning": "Shareholding provider is unavailable"}

    if shareholding.get("source") in {"fallback", "fmp"}:
        # FMP supplies holder rows here, not the NSE ownership breakdown.
        shareholding = {**shareholding, "percentages_available": False,
                        "categories": [], "historical": [],
                        **{key: None for key in ("promoter_holding", "fii_holding", "dii_holding", "public_holding", "government_holding")}}
    institutional_holders: list[dict[str, Any]] = []
    if isinstance(shareholding, dict):
        institutional_holders = [
            row for row in (shareholding.get("institutional_holders") or []) if isinstance(row, dict)
        ][:limit]
    if not institutional_holders:
        try:
            institutional_holders = (await fetcher.fmp.get_institutional_holders(symbol, limit=limit))[:limit]
        except Exception:
            institutional_holders = []

    insider_transactions = await _finnhub_insiders_with_fallback(fetcher, symbol, limit=limit)

    return {
        "ticker": symbol,
        "shareholding": shareholding,
        "institutional_holders": institutional_holders,
        "insider_transactions": insider_transactions[:limit],
        "source": {
            "shareholding": (shareholding or {}).get("source") if isinstance(shareholding, dict) else None,
            "institutional_holders": "fmp",
            "insider_transactions": "finnhub",
        },
    }


@router.get("/stocks/{ticker}/estimates")
async def estimates_adapter(ticker: str, limit: int = 24) -> dict[str, Any]:
    symbol = _normalize_symbol(ticker)
    if not symbol:
        raise HTTPException(status_code=400, detail="Ticker is required")
    fetcher = await get_unified_fetcher()

    analyst_estimates: list[dict[str, Any]] = []
    recommendation_trends: list[dict[str, Any]] = []
    price_target: dict[str, Any] = {}
    consensus: Any = {}

    try:
        analyst_estimates = await fetcher.fmp.get_analyst_estimates(symbol, limit=limit)
    except Exception:
        analyst_estimates = []
    try:
        recommendation_trends = await fetcher.finnhub.get_recommendation_trends(symbol)
    except Exception:
        recommendation_trends = []
    try:
        price_target = await fetcher.finnhub.get_price_target(symbol)
    except Exception:
        price_target = {}
    try:
        consensus = await fetcher.fetch_analyst_consensus(symbol)
    except Exception:
        consensus = {}

    return {
        "ticker": symbol,
        "analyst_estimates": analyst_estimates,
        "recommendation_trends": recommendation_trends,
        "price_target": price_target if isinstance(price_target, dict) else {},
        "consensus": consensus,
    }


@router.get("/stocks/{ticker}/esg")
async def esg_adapter(ticker: str, limit: int = 10) -> dict[str, Any]:
    symbol = _normalize_symbol(ticker)
    if not symbol:
        raise HTTPException(status_code=400, detail="Ticker is required")
    fetcher = await get_unified_fetcher()

    rows: list[dict[str, Any]] = []
    try:
        rows = await fetcher.fmp.get_esg_data(symbol, limit=limit)
    except Exception:
        rows = []
    latest = rows[0] if rows else {}

    return {
        "ticker": symbol,
        "latest": latest if isinstance(latest, dict) else {},
        "history": rows if isinstance(rows, list) else [],
        "source": "fmp",
    }


def _to_float(value: Any) -> float | None:
    if value in (None, "", "-", "NA", "N/A"):
        return None
    try:
        out = float(value)
        if math.isnan(out) or math.isinf(out):
            return None
        return out
    except (TypeError, ValueError):
        return None


_LABELS = {"ebit": "EBIT", "capex": "capital expenditure", "shares": "share count", "cash": "cash balance"}
_NOT_FOR_FINANCIALS = "Not applicable to banks and insurers"


def _absent(row: AnnualStatement | None, *names: str, when: str = "") -> list[str]:
    """Plain-English names of the statement lines that ``row`` does not have."""
    return [when + _LABELS.get(n, n.replace("_", " ")) for n in names if row is None or getattr(row, n) is None]


def _ratio(numerator: float | None, denominator: float | None) -> float | None:
    if numerator is None or denominator is None or denominator <= 0:
        return None
    return numerator / denominator


def _piotroski_inputs(row: AnnualStatement | None, suffix: str = "") -> dict[str, float | None]:
    if row is None:
        return {}
    return {
        f"roa{suffix}": _ratio(row.net_income, row.total_assets),
        f"lt_debt_ratio{suffix}": _ratio(row.long_term_debt, row.total_assets),
        f"current_ratio{suffix}": _ratio(row.current_assets, row.current_liabilities),
        f"shares_outstanding{suffix}": row.shares,
        f"gross_margin{suffix}": _ratio(row.gross_profit, row.revenue),
        f"asset_turnover{suffix}": _ratio(row.revenue, row.total_assets),
    }


@router.get("/stocks/{ticker}/scores")
async def scores(ticker: str) -> dict[str, Any]:
    symbol = ticker.strip().upper()
    if not symbol:
        raise HTTPException(status_code=400, detail="Ticker is required")

    snapshot = await fetch_stock_snapshot_coalesced(symbol)
    fetcher = await get_unified_fetcher()
    statements = load_statements(await fetcher.fetch_10yr_financials(symbol))
    now = statements[-1] if statements else AnnualStatement(fiscal_end="", source="")
    prev = statement_years_back(statements, 1)
    back3 = statement_years_back(statements, 3)
    financial = is_financial(statements, snapshot.get("sector"), snapshot.get("industry"))
    not_applicable = _NOT_FOR_FINANCIALS if financial else None
    mismatch = currency_mismatch(snapshot.get("currency"), now.currency)
    market_cap = _to_float(snapshot.get("market_cap"))
    no_market_cap = [] if market_cap else ["market cap"]
    pe = _to_float(snapshot.get("pe")) or None

    missing: dict[str, list[str]] = {}

    def settle(
        name: str, value: float | None, digits: int | None = None, *,
        blocked: str | None = None, absent: list[str] | None = None, otherwise: str = "The inputs must be positive",
    ) -> float | None:
        """Return the value, or None with the reason recorded under ``name``."""
        if blocked or value is None:
            missing[name] = [blocked] if blocked else absent or [otherwise]
            return None
        return value if digits is None else round(value, digits)

    checks = piotroski_f_score({
        "net_income": now.net_income,
        "operating_cash_flow": now.operating_cash_flow,
        **_piotroski_inputs(now),
        **_piotroski_inputs(prev, "_prev"),
    })
    if financial:
        checks = {"value": None, "evaluated": 0}
        missing["piotroski_f_score"] = [_NOT_FOR_FINANCIALS]
    elif checks["evaluated"] < 9:
        yearly = ("net_income", "total_assets", "long_term_debt", "current_assets", "current_liabilities",
                  "shares", "gross_profit", "revenue")
        missing["piotroski_f_score"] = (
            _absent(now, "operating_cash_flow", *yearly)
            + (_absent(prev, *yearly, when="prior-year ") if prev else ["a prior-year statement"])
        ) or ["Some ratios need positive denominators"]

    working_capital = (
        now.current_assets - now.current_liabilities
        if now.current_assets is not None and now.current_liabilities is not None else None
    )
    altman = altman_z_score({
        "working_capital": working_capital,
        "retained_earnings": now.retained_earnings,
        "ebit": now.ebit,
        "market_value_equity": market_cap,
        "total_liabilities": now.total_liabilities,
        "sales": now.revenue,
        "total_assets": now.total_assets,
    })
    altman = settle(
        "altman_z_score", altman, 4, blocked=not_applicable or mismatch,
        absent=_absent(now, "current_assets", "current_liabilities", "retained_earnings", "ebit",
                       "total_liabilities", "revenue", "total_assets") + no_market_cap)

    graham = settle(
        "graham_number", graham_number(_ratio(now.net_income, now.shares), _ratio(now.equity, now.shares)), 4,
        blocked=mismatch, absent=_absent(now, "net_income", "shares", "equity"),
        otherwise="Earnings and book value per share must be positive")

    prior_income = prev.net_income if prev else None
    growth = (
        (now.net_income - prior_income) / prior_income * 100.0
        if now.net_income is not None and prior_income is not None and prior_income > 0 else None
    )
    growth = settle(
        "earnings_growth_pct", growth, absent=_absent(now, "net_income") + _absent(prev, "net_income", when="prior-year "),
        otherwise="Prior-year net income was not positive")
    pe = settle("pe", pe, absent=["P/E ratio"])
    peg = settle(
        "peg_ratio", peg_ratio(pe, growth), 4,
        absent=missing.get("pe", []) + missing.get("earnings_growth_pct", []),
        otherwise="P/E and earnings growth must be positive")
    earnings_yield = settle("earnings_yield", 1.0 / pe if pe else None, absent=["P/E ratio"])

    def no_capital(row: AnnualStatement | None, when: str = "") -> list[str]:
        return _absent(row, "equity", "total_debt", when=when) if row is None or row.invested_capital is None else []

    roic = settle(
        "roic", return_on_invested_capital(
            now.ebit, now.tax_rate, now.invested_capital, prev.invested_capital if prev else None),
        blocked=not_applicable,
        absent=_absent(now, "ebit", "tax_rate") + no_capital(now) + no_capital(prev, "prior-year "),
        otherwise="Average equity plus debt must be positive")
    magic_rank = settle(
        "magic_formula_rank", magic_formula_rank(earnings_yield, roic), 6,
        absent=missing.get("earnings_yield", []) + missing.get("roic", []))

    dupont = dupont_analysis(now.net_income, now.revenue, now.total_assets, now.equity)
    for name, inputs in {
        "profit_margin": ("net_income", "revenue"),
        "asset_turnover": ("revenue", "total_assets"),
        "equity_multiplier": ("total_assets", "equity"),
        "roe": ("net_income", "equity"),
    }.items():
        settle(name, dupont[name], absent=_absent(now, *inputs))

    def days(balance: float | None, flow: float | None) -> float | None:
        ratio = _ratio(balance, flow)
        return None if ratio is None else ratio * 365.0

    ccc = settle(
        "cash_conversion_cycle",
        cash_conversion_cycle(
            days(now.receivables, now.revenue), days(now.inventory, now.cost_of_revenue), days(now.payables, now.cost_of_revenue)),
        2, blocked=not_applicable,
        absent=_absent(now, "receivables", "revenue", "inventory", "cost_of_revenue", "payables"))
    fcfy = settle(
        "fcf_yield_pct", fcf_yield(now.free_cash_flow, market_cap), 4, blocked=not_applicable or mismatch,
        absent=_absent(now, "free_cash_flow") + no_market_cap)

    def growth_3y(name: str, line: str) -> float | None:
        return settle(
            name, cagr(getattr(back3, line) if back3 else None, getattr(now, line), 3), 4,
            absent=_absent(now, line) + (_absent(back3, line, when="three-years-earlier ") if back3 else ["a statement from three years earlier"]),
            otherwise="The figure must be positive in both years")

    return {
        "ticker": symbol,
        "currency": now.currency,
        "fiscal_end": now.fiscal_end or None,
        "source": now.source or None,
        "financial": financial,
        "piotroski_f_score": checks["value"],
        "piotroski_evaluated": checks["evaluated"],
        "piotroski_total": 9,
        "altman_z_score": altman,
        "graham_number": graham,
        "peg_ratio": peg,
        "magic_formula_rank": magic_rank,
        "dupont_analysis": dupont,
        "cash_conversion_cycle": ccc,
        "fcf_yield_pct": fcfy,
        "cagr": {
            "revenue_3y_pct": growth_3y("revenue_3y_pct", "revenue"),
            "profit_3y_pct": growth_3y("profit_3y_pct", "net_income"),
        },
        "inputs": {
            "pe": pe,
            "earnings_growth_pct": growth,
            "earnings_yield": earnings_yield,
            "roic": roic,
        },
        "missing": missing,
    }
