from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Optional, Tuple

from backend.core.fundamental_scores import currency_mismatch
from backend.underwriting.rates import default_rates
from backend.underwriting.statements import is_financial, load_statements

# Reverse DCF — back out the annual cash-flow growth rate that justifies today's
# enterprise value, then judge how demanding that growth is versus the company's
# own historical revenue/profit CAGR.
#
# Model (sum-of-parts with a Gordon terminal value):
#   EV = sum_{t=1..N} CF0*(1+g)^t / (1+r)^t  +  TV / (1+r)^N
#   TV = CFN*(1+g_t) / (r - g_t),  CFN = CF0*(1+g)^N
#
# g is solved numerically (bisection on [-0.5, 1.0], tolerance 1e-6).

_MIN_GROWTH = -0.5
_MAX_GROWTH = 1.0
_BISECT_TOL = 1e-6
_YEARS_PER_CAGR = 365.25
_FISCAL_DRIFT = timedelta(days=45)  # 52/53-week fiscal years do not end on the same date


def _to_float(value: Any) -> Optional[float]:
    if value is None or value == "" or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        out = float(value)
        return out if out == out else None
    try:
        out = float(value)
        return out if out == out else None
    except (TypeError, ValueError):
        return None


def projected_ev(cf0: float, discount_rate: float, growth: float, terminal_growth: float, years: int) -> float:
    """Present value of the projected cash flows + terminal value at growth ``growth``."""
    base = 1.0 + growth
    disc = 1.0 + discount_rate
    total = 0.0
    for t in range(1, years + 1):
        total += cf0 * (base / disc) ** t
    cf_n = cf0 * base ** years
    tv = cf_n * (1.0 + terminal_growth) / (discount_rate - terminal_growth)
    total += tv / disc ** years
    return total


def solve_implied_growth(
    cf0: Optional[float],
    discount_rate: float,
    terminal_growth: float,
    years: int,
    enterprise_value: Optional[float],
) -> Optional[float]:
    """Bisection on [-0.5, 1.0] for the growth that reproduces ``enterprise_value``.

    Returns the implied annual growth (a fraction, e.g. 0.08) or ``None`` when the
    situation is not meaningful (non-positive base cash flow, r <= terminal growth,
    or no root in the searchable range).
    """
    cf0 = _to_float(cf0)
    if cf0 is None or cf0 <= 0:
        return None
    enterprise_value = _to_float(enterprise_value)
    if enterprise_value is None or enterprise_value <= 0:
        return None
    discount_rate = _to_float(discount_rate)
    terminal_growth = _to_float(terminal_growth)
    if discount_rate is None or terminal_growth is None:
        return None
    if discount_rate <= terminal_growth:
        return None
    if years < 1:
        return None

    def npv(g: float) -> float:
        return projected_ev(cf0, discount_rate, g, terminal_growth, years) - enterprise_value

    f_lo = npv(_MIN_GROWTH)
    f_hi = npv(_MAX_GROWTH)
    # npv is strictly increasing in g when cf0 > 0. If the root lies outside the
    # searchable band the market is pricing in growth we cannot back out.
    if f_lo > 0 or f_hi < 0:
        return None

    lo, hi = _MIN_GROWTH, _MAX_GROWTH
    for _ in range(200):
        mid = (lo + hi) / 2.0
        f_mid = npv(mid)
        if abs(hi - lo) < _BISECT_TOL:
            return mid
        if f_mid < 0:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2.0


def _cagr(points: list[Tuple[datetime, float]], horizon_years: float) -> Optional[float]:
    """Annualized growth over a window ending on the latest observation.

    Returns ``None`` when the series does not extend ``horizon_years`` back from the
    most recent point, or when either end is not positive enough to take a root of.
    """
    if not points or horizon_years <= 0:
        return None
    ordered = sorted(points, key=lambda x: x[0])
    latest_date, latest_value = ordered[-1]
    cutoff = latest_date - timedelta(days=int(horizon_years * _YEARS_PER_CAGR))
    starts = [p for p in ordered if p[0] <= cutoff + _FISCAL_DRIFT]
    if not starts:
        return None
    start_date, start_value = starts[-1]
    if start_value <= 0 or latest_value <= 0:
        return None
    years = (latest_date - start_date).days / _YEARS_PER_CAGR
    if years <= 0:
        return None
    return (latest_value / start_value) ** (1.0 / years) - 1.0


def historical_cagr(revenue: list[Tuple[datetime, float]], profit: list[Tuple[datetime, float]]) -> dict[str, Optional[float]]:
    return {
        "revenue_cagr_3y": _cagr(revenue, 3),
        "revenue_cagr_5y": _cagr(revenue, 5),
        "profit_cagr_3y": _cagr(profit, 3),
        "profit_cagr_5y": _cagr(profit, 5),
    }


def _best_historical(historical: dict[str, Optional[float]]) -> Optional[float]:
    for key in ("revenue_cagr_5y", "profit_cagr_5y", "revenue_cagr_3y", "profit_cagr_3y"):
        if historical.get(key) is not None:
            return historical[key]
    return None


def verdict_for(implied_growth: float, hist_growth: float) -> str:
    """Map (implied − historical) spread in percentage points to a verdict label."""
    diff = (implied_growth - hist_growth) * 100.0
    if diff > 10.0:
        return "priced_for_perfection"
    if diff >= 3.0:
        return "demanding"
    if diff >= -5.0:
        return "reasonable"
    return "undemanding"


def build_reverse_dcf(
    symbol: str,
    *,
    price: Any,
    market_cap: Any,
    currency: Optional[str],
    financials: Any,
    discount_rate: Optional[float],
    terminal_growth: Optional[float],
    years: int,
    basis: str = "fcf",
    beta: Any = None,
    sector: Optional[str] = None,
    industry: Optional[str] = None,
) -> dict[str, Any]:
    """Pure builder: turn a snapshot + financials payload into a ReverseDcf document.

    A rate left as ``None`` takes the shared default for the currency and beta.
    """
    symbol_out = str(symbol).upper() if symbol else symbol
    basis = "net_income" if str(basis or "").strip().lower() == "net_income" else "fcf"

    notes: list[str] = [
        "Implied growth is the annual cash-flow growth rate that justifies today's "
        "enterprise value (market cap + net debt)."
    ]

    statements = load_statements(financials)
    latest = statements[-1] if statements else None
    financial = is_financial(statements, sector, industry)
    mismatch = currency_mismatch(currency, latest.currency if latest else None)

    default_discount, default_growth = default_rates(currency or (latest.currency if latest else None), beta)
    discount_rate_f = float(default_discount if discount_rate is None else discount_rate)
    terminal_growth_f = float(default_growth if terminal_growth is None else terminal_growth)

    # The response has one currency label, so figures in another currency are withheld rather than mislabelled.
    base_cf: Optional[float] = None
    net_debt: Optional[float] = None
    if latest is not None and not mismatch:
        base_cf = latest.net_income if basis == "net_income" else latest.free_cash_flow
        if latest.total_debt is not None and latest.cash is not None:
            net_debt = latest.total_debt - latest.cash

    market_cap_f = _to_float(market_cap)
    if market_cap_f is not None and market_cap_f <= 0:
        market_cap_f = None
    enterprise_value = market_cap_f + net_debt if market_cap_f is not None and net_debt is not None else None
    if financial:
        enterprise_value = None

    def series(name: str) -> list[Tuple[datetime, float]]:
        return [(datetime.fromisoformat(s.fiscal_end), getattr(s, name)) for s in statements if getattr(s, name) is not None]

    historical = historical_cagr(series("revenue"), series("net_income"))
    hist = _best_historical(historical)

    implied = solve_implied_growth(base_cf, discount_rate_f, terminal_growth_f, int(years), enterprise_value)
    implied_pct: Optional[float] = None

    verdict = "not_meaningful"
    if implied is not None:
        implied_pct = round(implied * 100, 4)
        if hist is None:
            notes.append("No positive historical growth is available, so the implied growth has nothing to be compared with.")
        else:
            verdict = verdict_for(implied, hist)
    elif financial:
        notes.append("Free cash flow and enterprise value do not apply to banks and insurers.")
    elif mismatch:
        notes.append(f"{mismatch}, so the two cannot be compared.")
    elif base_cf is None:
        notes.append("Base cash flow is missing from the latest annual statement.")
    elif base_cf <= 0:
        notes.append("Base cash flow is non-positive; no meaningful implied growth.")
    elif market_cap_f is None:
        notes.append("Market cap unavailable; enterprise value cannot be formed.")
    elif net_debt is None:
        notes.append("Debt or cash is missing from the balance sheet; enterprise value cannot be formed.")
    elif enterprise_value <= 0:
        notes.append("Net cash exceeds the market cap, so enterprise value is not positive.")
    elif discount_rate_f <= terminal_growth_f:
        notes.append("Discount rate is not greater than the terminal growth rate; no solution.")
    else:
        notes.append(
            "No implied growth in the range [{:.0f}%, {:.0f}%]; the market price "
            "implies growth outside the solvable band.".format(_MIN_GROWTH * 100, _MAX_GROWTH * 100)
        )

    # Centred on the applied rates, so the middle cell is the headline figure.
    rates = [discount_rate_f if i == 0 else round(discount_rate_f + i * 0.01, 6) for i in range(-2, 3)]
    growths = [terminal_growth_f if i == 0 else round(terminal_growth_f + i * 0.005, 6) for i in range(-2, 3)]
    grid: list[list[Optional[float] | None]] = []
    for r in rates:
        row: list[Optional[float]] = []
        for g_t in growths:
            if r <= 0 or r <= g_t:
                row.append(None)
                continue
            g = solve_implied_growth(base_cf, r, g_t, int(years), enterprise_value)
            row.append(round(g * 100, 4) if g is not None else None)
        grid.append(row)

    return {
        "symbol": symbol_out,
        "currency": currency,
        "price": _to_float(price),
        "market_cap": market_cap_f,
        "net_debt": net_debt,
        "basis": basis,
        "base_cash_flow": base_cf,
        "discount_rate": discount_rate_f,
        "terminal_growth": terminal_growth_f,
        "years": int(years),
        "implied_growth_pct": implied_pct,
        "historical": historical,
        "verdict": verdict,
        "sensitivity": {
            "discount_rates": rates,
            "terminal_growths": growths,
            "implied_growth_pct": grid,
        },
        "notes": notes,
    }
