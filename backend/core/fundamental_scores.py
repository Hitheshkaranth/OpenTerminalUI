from __future__ import annotations

from datetime import date
import math
from typing import Any


def _to_float(value: Any) -> float | None:
    if value in (None, "", "NA", "N/A", "-"):
        return None
    try:
        out = float(value)
        if math.isnan(out) or math.isinf(out):
            return None
        return out
    except (TypeError, ValueError):
        return None


def _safe_div(numerator: Any, denominator: Any) -> float | None:
    n = _to_float(numerator)
    d = _to_float(denominator)
    if n is None or d is None or d == 0:
        return None
    return n / d


def piotroski_f_score(financials: dict[str, Any]) -> dict[str, Any]:
    """Nine checks, each 1, 0 or None. A check whose inputs are absent is neither passed nor failed."""
    net_income = _to_float(financials.get("net_income"))
    cfo = _to_float(financials.get("operating_cash_flow"))

    def check(left: str, right: str, passes) -> int | None:
        a, b = _to_float(financials.get(left)), _to_float(financials.get(right))
        return None if a is None or b is None else int(passes(a, b))

    components = [
        None if net_income is None else int(net_income > 0),
        None if cfo is None else int(cfo > 0),
        check("roa", "roa_prev", lambda now, prev: now > prev),
        check("operating_cash_flow", "net_income", lambda cash, profit: cash > profit),
        check("lt_debt_ratio", "lt_debt_ratio_prev", lambda now, prev: now < prev or now == prev == 0),
        check("current_ratio", "current_ratio_prev", lambda now, prev: now > prev),
        check("shares_outstanding", "shares_outstanding_prev", lambda now, prev: now <= prev),
        check("gross_margin", "gross_margin_prev", lambda now, prev: now > prev),
        check("asset_turnover", "asset_turnover_prev", lambda now, prev: now > prev),
    ]
    evaluated = [c for c in components if c is not None]
    return {"value": sum(evaluated) if evaluated else None, "evaluated": len(evaluated), "components": components}


def altman_z_score(financials: dict[str, Any]) -> float | None:
    wc = _to_float(financials.get("working_capital"))
    re = _to_float(financials.get("retained_earnings"))
    ebit = _to_float(financials.get("ebit"))
    mve = _to_float(financials.get("market_value_equity"))
    tl = _to_float(financials.get("total_liabilities"))
    sales = _to_float(financials.get("sales"))
    ta = _to_float(financials.get("total_assets"))
    if None in (wc, re, ebit, mve, tl, sales, ta) or ta <= 0 or tl <= 0 or mve <= 0:
        return None
    return float(1.2 * (wc / ta) + 1.4 * (re / ta) + 3.3 * (ebit / ta) + 0.6 * (mve / tl) + 1.0 * (sales / ta))


def graham_number(eps: float | None, book_value: float | None) -> float | None:
    eps_f = _to_float(eps)
    bv_f = _to_float(book_value)
    if eps_f is None or bv_f is None or eps_f <= 0 or bv_f <= 0:
        return None
    return float(math.sqrt(22.5 * eps_f * bv_f))


def peg_ratio(pe: float | None, earnings_growth: float | None) -> float | None:
    pe_f = _to_float(pe)
    growth_f = _to_float(earnings_growth)
    if pe_f is None or growth_f is None or pe_f <= 0 or growth_f <= 0:
        return None
    return float(pe_f / growth_f)


def magic_formula_rank(earnings_yield: float | None, roic: float | None) -> float | None:
    ey = _to_float(earnings_yield)
    r = _to_float(roic)
    if ey is None or r is None:
        return None
    return float(ey + r)


def return_on_invested_capital(
    ebit: float | None, tax_rate: float | None, capital: float | None, capital_prev: float | None
) -> float | None:
    """NOPAT / average (equity + debt), tax rate clamped to 0-35%."""
    if None in (ebit, tax_rate, capital, capital_prev) or capital + capital_prev <= 0:
        return None
    return ebit * (1 - min(max(tax_rate, 0.0), 0.35)) / ((capital + capital_prev) / 2)


def dupont_analysis(
    net_income: float | None, revenue: float | None, assets: float | None, equity: float | None
) -> dict[str, float | None]:
    # Negative equity turns a loss into a positive ROE, so the equity ratios need it above zero.
    equity_f = _to_float(equity)
    positive_equity = equity_f if equity_f is not None and equity_f > 0 else None
    return {
        "profit_margin": _safe_div(net_income, revenue),
        "asset_turnover": _safe_div(revenue, assets),
        "equity_multiplier": _safe_div(assets, positive_equity),
        "roe": _safe_div(net_income, positive_equity),
    }


def cash_conversion_cycle(dso: float | None, dio: float | None, dpo: float | None) -> float | None:
    dso_f = _to_float(dso)
    dio_f = _to_float(dio)
    dpo_f = _to_float(dpo)
    if dso_f is None or dio_f is None or dpo_f is None:
        return None
    return dso_f + dio_f - dpo_f


def fcf_yield(fcf: float | None, market_cap: float | None) -> float | None:
    fcf_f = _to_float(fcf)
    mcap_f = _to_float(market_cap)
    if fcf_f is None or mcap_f is None or mcap_f <= 0:
        return None
    return float((fcf_f / mcap_f) * 100)


def cagr(start_value: float | None, end_value: float | None, years: float) -> float | None:
    s = _to_float(start_value)
    e = _to_float(end_value)
    y = _to_float(years)
    if s is None or e is None or y is None or s <= 0 or e <= 0 or y <= 0:
        return None
    return float(((e / s) ** (1.0 / y) - 1.0) * 100)


def statement_years_back(statements: list[Any], years: int) -> Any | None:
    """The annual statement ending about ``years`` before the latest one, or None when that year is absent."""
    if not statements:
        return None
    latest = date.fromisoformat(statements[-1].fiscal_end)
    # 52/53-week fiscal years drift by days; 45 days of slack cannot reach a neighbouring year.
    gap = {s.fiscal_end: abs((latest - date.fromisoformat(s.fiscal_end)).days - years * 365.25) for s in statements}
    nearest = min(statements, key=lambda s: gap[s.fiscal_end])
    return nearest if gap[nearest.fiscal_end] <= 45 else None


def currency_mismatch(price_currency: Any, statement_currency: Any) -> str | None:
    """The reason price and statements cannot be compared, or None when both are not known to differ."""
    price, statement = str(price_currency or "").upper(), str(statement_currency or "").upper()
    if price and statement and price != statement:
        return f"The price is in {price} but the statements are in {statement}"
    return None
