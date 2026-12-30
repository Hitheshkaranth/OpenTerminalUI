"""Bear, base and bull valuation: pure functions over annual statements.

Operating companies are valued on free cash flow (``fcff``), banks and insurers on book equity
(``residual_income``). Growth is paid for by reinvestment at the end of the year before it happens,
so growth earning exactly the discount rate adds no value.

The caps and widths used for the default cases are this project's conventions; all are editable.
"""
from __future__ import annotations

from datetime import date
import math
from statistics import median, stdev
from typing import Any, Callable

from backend.underwriting.rates import default_rates
from backend.underwriting.statements import AnnualStatement

_CASES = ("bear", "base", "bull")
_EXPLICIT_YEARS = 5
_MAX_FADE_YEARS = 30
_DEFAULT_TAX = 0.25
_MAX_TAX = 0.35
_BOUNDS = {
    "discount_rate": (0.03, 0.30),
    "terminal_growth": (-0.02, 0.08),
    "growth": (-0.5, 0.6),
    "margin": (-0.5, 0.8),
    "ronic": (0.01, 3.0),
    "roe": (-0.5, 1.5),
}
_LABELS = {
    "discount_rate": "Discount rate", "terminal_growth": "Terminal growth", "growth": "growth",
    "margin": "operating margin", "ronic": "return on new capital", "roe": "return on equity",
}
_CASE_FIELDS = {"fcff": ("growth", "margin", "ronic"), "residual_income": ("growth", "roe")}
_WEIGHTS = {"bear": 0.25, "base": 0.5, "bull": 0.25}


def _clamp(x: float, low: float, high: float) -> float:
    return max(low, min(high, x))


def _bounded(name: str, x: float) -> float:
    return round(_clamp(x, *_BOUNDS[name]), 6)


# --- history -----------------------------------------------------------------------------------

def _years_between(start: AnnualStatement, end: AnnualStatement) -> float:
    return (date.fromisoformat(end.fiscal_end) - date.fromisoformat(start.fiscal_end)).days / 365.25


def _cagr(statements: list[AnnualStatement], name: str) -> tuple[float, int] | None:
    """(yearly growth, span in years) over three years, or the longest shorter span with data."""
    latest = statements[-1]
    end = getattr(latest, name)
    if not end or end <= 0:
        return None
    for row in statements[:-1]:
        years, start = _years_between(row, latest), getattr(row, name)
        # 0.1 allows for 52/53-week fiscal years.
        if 0.9 <= years <= 3.1 and start and start > 0:
            return (end / start) ** (1 / years) - 1, round(years)
    return None


def _yearly_growth(statements: list[AnnualStatement], name: str) -> list[float]:
    rows = [s for s in statements if (getattr(s, name) or 0) > 0]
    return [(getattr(b, name) / getattr(a, name)) ** (1 / _years_between(a, b)) - 1
            for a, b in zip(rows, rows[1:]) if _years_between(a, b) >= 0.9]


def _roe_history(statements: list[AnnualStatement]) -> list[float]:
    """Net income over opening equity, the same definition the valuation projects."""
    return [b.net_income / a.equity for a, b in zip(statements, statements[1:])
            if b.net_income is not None and a.equity and a.equity > 0 and 0.9 <= _years_between(a, b) <= 1.1]


def _width(values: list[float], low: float, high: float) -> float:
    return _clamp(stdev(values) if len(values) > 1 else low, low, high)


def _tax(statements: list[AnnualStatement]) -> float | None:
    rates = [s.tax_rate for s in statements if s.tax_rate is not None]
    return _clamp(median(rates), 0.0, _MAX_TAX) if rates else None


# --- default cases -----------------------------------------------------------------------------

def default_assumptions(
    statements: list[AnnualStatement], *, currency: str | None, beta: Any, financial: bool
) -> dict[str, Any] | None:
    """Editable starting cases, or None when the latest year lacks a positive required input."""
    if not statements:
        return None
    latest = statements[-1]
    r, terminal = default_rates(currency, beta)
    required = ((latest.equity, latest.net_income, latest.shares) if financial
                else (latest.revenue, latest.ebit, latest.shares, latest.invested_capital))
    if any(x is None or x <= 0 for x in required):
        return None
    cases = _default_equity_cases(statements) if financial else _default_fcff_cases(statements, r, terminal)
    return {
        "model": "residual_income" if financial else "fcff",
        "discount_rate": r,
        "terminal_growth": terminal,
        "cases": {name: {**cases[name], "weight": _WEIGHTS[name]} for name in _CASES},
    }


def _default_fcff_cases(statements: list[AnnualStatement], r: float, terminal: float) -> dict[str, dict[str, Any]]:
    latest = statements[-1]
    past = _cagr(statements, "revenue")
    growth = _clamp(past[0] if past else terminal, 0.0, 0.15)
    growth_width = _width(_yearly_growth(statements, "revenue"), 0.03, 0.10)

    actual = latest.ebit / latest.revenue
    margin = min(actual, _BOUNDS["margin"][1])
    if actual > margin:
        # Income above the input limit has to shrink, and faster growth then lowers value: keep growth equal.
        growth_width = 0.0
    margins = [s.ebit / s.revenue for s in statements if s.ebit is not None and s.revenue and s.revenue > 0]
    # At most half the margin, so a thin-margin bear case is not a permanent loss.
    margin_width = min(_width(margins, max(0.01, 0.1 * margin), 0.10), 0.5 * margin)

    tax = _tax(statements)
    nopat = latest.ebit * (1 - (_DEFAULT_TAX if tax is None else tax))
    capital = latest.invested_capital
    prior = statements[-2].invested_capital if len(statements) > 1 else None
    if prior and prior > 0:
        capital = (capital + prior) / 2
    ronic = _clamp(nopat / capital, r, 0.40)

    def case(g: float, m: float, ret: float, fade: int) -> dict[str, Any]:
        return {"growth": _bounded("growth", g), "margin": _bounded("margin", m),
                "ronic": _bounded("ronic", ret), "fade_years": fade}

    return {
        "bear": case(growth - growth_width, margin - margin_width, r, 5),
        "base": case(growth, margin, ronic, 10),
        "bull": case(growth + growth_width, margin + margin_width, min(ronic * 1.25, 0.50), 15),
    }


def _default_equity_cases(statements: list[AnnualStatement]) -> dict[str, dict[str, Any]]:
    latest = statements[-1]
    history = _roe_history(statements)
    roe = median(history) if history else latest.net_income / latest.equity
    width = _width(history, 0.02, 0.08)
    past = _cagr(statements, "equity")
    growth = _clamp(past[0] if past else 0.0, 0.0, 0.12)

    # Only ROE separates the cases: below the discount rate, faster growth or a longer fade lowers value.
    def case(level: float) -> dict[str, Any]:
        level = _bounded("roe", level)
        return {"growth": _bounded("growth", min(growth, max(0.0, level))), "roe": level, "fade_years": 10}

    return {"bear": case(roe - width), "base": case(roe), "bull": case(roe + width)}


# --- input checks ------------------------------------------------------------------------------

def _number(raw: Any, label: str) -> float:
    try:
        out = float(raw) if not isinstance(raw, (bool, str)) else math.nan
    except (TypeError, ValueError, OverflowError):
        out = math.nan
    if not math.isfinite(out):
        raise ValueError(f"{label} must be a number.")
    return out


def _in_bounds(raw: Any, name: str, prefix: str = "") -> float:
    label = f"{prefix}{_LABELS[name]}"
    out = _number(raw, label)
    low, high = _BOUNDS[name]
    if not low <= out <= high:
        raise ValueError(f"{label} must be between {low * 100:g}% and {high * 100:g}%.")
    return out


def _checked(assumptions: Any, financial: bool) -> tuple[str, float, float, dict[str, dict[str, Any]]]:
    if not isinstance(assumptions, dict) or assumptions.get("model") not in _CASE_FIELDS:
        raise ValueError("Model must be fcff or residual_income.")
    model = assumptions["model"]
    if financial and model == "fcff":
        raise ValueError("Banks and insurers are valued with the residual_income model, not fcff.")
    if not financial and model == "residual_income":
        raise ValueError("The residual_income model is only for banks and insurers; use fcff.")
    r = _in_bounds(assumptions.get("discount_rate"), "discount_rate")
    terminal = _in_bounds(assumptions.get("terminal_growth"), "terminal_growth")
    if terminal >= r:
        raise ValueError("Terminal growth must be below the discount rate.")

    given = assumptions.get("cases")
    if not isinstance(given, dict) or set(given) != set(_CASES):
        raise ValueError("Cases must be exactly bear, base and bull.")
    allowed = {*_CASE_FIELDS[model], "fade_years", "weight"}
    cases: dict[str, dict[str, Any]] = {}
    for name in _CASES:
        raw, prefix = given[name], f"{name.capitalize()} "
        if not isinstance(raw, dict):
            raise ValueError(f"{prefix}case must be an object.")
        extra = sorted(str(k) for k, v in raw.items() if v is not None and k not in allowed)
        if extra:
            raise ValueError(f"{prefix}case has inputs the {model} model does not use: {', '.join(extra)}.")
        case: dict[str, Any] = {f: _in_bounds(raw.get(f), f, prefix) for f in _CASE_FIELDS[model]}
        fade = _number(raw.get("fade_years"), f"{prefix}fade years")
        if fade != int(fade) or not 0 <= fade <= _MAX_FADE_YEARS:
            raise ValueError(f"{prefix}fade years must be a whole number from 0 to {_MAX_FADE_YEARS}.")
        case["fade_years"] = int(fade)
        case["weight"] = _number(raw.get("weight"), f"{prefix}weight")
        if not 0 <= case["weight"] <= 1:
            raise ValueError(f"{prefix}weight must be between 0 and 1.")
        cases[name] = case
    if sum(c["weight"] for c in cases.values()) <= 0:
        raise ValueError("Case weights must add up to more than zero.")
    return model, r, terminal, cases


# --- projections -------------------------------------------------------------------------------

def _fades(start: float, end: float, years: int) -> list[float]:
    """Constant for the explicit years, then linear, reaching ``end`` in the last fade year."""
    return [start] * _EXPLICIT_YEARS + [start + (end - start) * k / years for k in range(1, years + 1)]


def _row(year: int, growth: float, **values: float) -> dict[str, Any]:
    return {"year": year, "stage": "explicit" if year <= _EXPLICIT_YEARS else "fade", "growth": growth,
            "revenue": None, "margin": None, "nopat": None, "fcf": None, "roe": None, "residual_income": None,
            **values}


def _project_fcff(
    revenue: float, margin0: float, tax: float, case: dict[str, Any], r: float, terminal: float
) -> tuple[float, float, list[dict[str, Any]]]:
    """(enterprise value, reinvestment paid today, yearly projection)."""
    growth = _fades(case["growth"], terminal, case["fade_years"])
    ronic = _fades(case["ronic"], r, case["fade_years"])
    n = len(growth)
    revenues, margins, nopat = [revenue], [margin0], [revenue * margin0 * (1 - tax)]
    for t in range(1, n + 1):
        revenues.append(revenues[-1] * (1 + growth[t - 1]))
        margins.append(margin0 + (case["margin"] - margin0) * min(t, _EXPLICIT_YEARS) / _EXPLICIT_YEARS)
        nopat.append(revenues[t] * margins[t] * (1 - tax))
    # reinvest[t] is paid at the end of year t and funds growth in year t+1.
    reinvest = [max(0.0, growth[t] * nopat[t] / ronic[t]) for t in range(n)] + [0.0]
    ev = -reinvest[0] + sum((nopat[t] - reinvest[t]) / (1 + r) ** t for t in range(1, n + 1))
    ev += nopat[n] / r / (1 + r) ** n
    rows = [_row(t, growth[t - 1], revenue=revenues[t], margin=margins[t], nopat=nopat[t], fcf=nopat[t] - reinvest[t])
            for t in range(1, n + 1)]
    return ev, reinvest[0], rows


def _project_equity(book: float, case: dict[str, Any], r: float, terminal: float) -> tuple[float, list[dict[str, Any]]]:
    """(equity value, yearly projection)."""
    total, rows = book, []
    years = zip(_fades(case["growth"], terminal, case["fade_years"]), _fades(case["roe"], r, case["fade_years"]))
    for t, (growth, roe) in enumerate(years, start=1):
        excess = (roe - r) * book
        total += excess / (1 + r) ** t
        rows.append(_row(t, growth, roe=roe, residual_income=excess))
        book *= 1 + growth
    return total, rows


# --- price-implied input -----------------------------------------------------------------------

def _solve(per_share: Callable[[float], float], price: float, variable: str, base: float) -> tuple[list[float], list[float]]:
    """(every input that gives the price, values over the non-negative part of the range).

    Value can rise and then fall with growth, so the whole range is scanned for crossings.
    """
    low, high = (round(b * 100) for b in _BOUNDS[variable])
    grid = sorted({*(k / 100 for k in range(low, high + 1)), base})
    gaps = [per_share(x) - price for x in grid]
    roots = [x for x, gap in zip(grid, gaps) if gap == 0]
    for a, b, gap_a, gap_b in zip(grid, grid[1:], gaps, gaps[1:]):
        if gap_a == 0 or gap_b == 0 or (gap_a > 0) == (gap_b > 0):
            continue
        for _ in range(60):
            mid = (a + b) / 2
            if (per_share(mid) - price > 0) == (gap_a > 0):
                a = mid
            else:
                b = mid
        roots.append((a + b) / 2)
    return roots, [gap + price for x, gap in zip(grid, gaps) if x >= 0]


def _implied(
    per_share: Callable[[float], float], price: float | None, variable: str, base: float,
    history: tuple[float, str] | None, *, flat: bool,
) -> dict[str, Any]:
    name = "revenue growth" if variable == "growth" else "return on equity"
    out = {"variable": variable, "value": None, "base": base, "history": history[0] if history else None}
    if price is None:
        return {**out, "status": "no_price",
                "text": f"No price in the statement currency is available, so the {name} it implies cannot be worked out."}
    roots, values = _solve(per_share, price, variable, base)
    if max(values) - min(values) < 0.01 * max(map(abs, values)):
        text = ("New investment earns the discount rate in the base case, so growth itself adds no value "
                "and the price does not point to a particular growth rate.") if flat else (
                f"Changing {name} barely changes this value, so the price does not point to a particular rate.")
        return {**out, "status": "not_sensitive", "text": text}
    if not roots:
        low, high = _BOUNDS[variable]
        return {**out, "status": "out_of_range",
                "text": f"No {name} between {low:.0%} and {high:.0%} a year gives the current price "
                        "with the other base-case inputs unchanged."}
    solved = min(roots, key=lambda x: abs(x - base))
    text = (f"The current price matches {name} of {solved:.1%} a year for {_EXPLICIT_YEARS} years, "
            f"compared with {base:.1%} in the base case")
    text += f" and {history[0]:.1%} {history[1]}." if history else "."
    if len(roots) > 1:
        text += " Another rate also gives this price; the one closest to the base case is shown."
    return {**out, "value": solved, "status": "solved", "text": text}


# --- valuation ---------------------------------------------------------------------------------

def value(
    statements: list[AnnualStatement], assumptions: dict[str, Any], *, price: float | None, financial: bool
) -> dict[str, Any]:
    """Value each case per share. Raises ValueError with a one-sentence message for unusable input."""
    model, r, terminal, cases = _checked(assumptions, financial)
    if price is not None and _number(price, "Price") <= 0:
        raise ValueError("Price must be above zero.")
    if not statements:
        raise ValueError("No annual statements are available.")
    latest = statements[-1]
    if not latest.shares or latest.shares <= 0:
        raise ValueError("The latest statement has no share count.")
    shares = latest.shares
    notes: list[str] = []

    if model == "fcff":
        if not latest.revenue or latest.revenue <= 0 or latest.ebit is None:
            raise ValueError("The latest statement lacks the revenue or operating income this valuation needs.")
        revenue, margin0 = latest.revenue, latest.ebit / latest.revenue
        tax = _tax(statements)
        if tax is None:
            tax = _DEFAULT_TAX
            notes.append(f"No tax rate is reported, so {_DEFAULT_TAX:.0%} is assumed.")
        if latest.total_debt is None:
            notes.append("Total debt is not reported, so none is deducted and the value may be too high.")
        if latest.cash is None:
            notes.append("Cash is not reported, so none is added and the value may be too low.")
        claims = ((latest.total_debt or 0.0) - (latest.cash or 0.0)
                  + (latest.minority_interest or 0.0) + (latest.preferred or 0.0))

        def run(case: dict[str, Any]) -> tuple[float, float | None, list[dict[str, Any]]]:
            ev, _, rows = _project_fcff(revenue, margin0, tax, case, r, terminal)
            return ev - claims, ev, rows

        variable = "growth"
        past = _cagr(statements, "revenue")
        history = (past[0], f"over the last {past[1]} year{'s' if past[1] > 1 else ''}") if past else None
        flat = abs(cases["base"]["ronic"] - r) < 1e-9
        nopat = latest.ebit * (1 - tax)
        no_growth = (nopat / r - claims) / shares if nopat > 0 else None
        if any(_project_fcff(revenue, margin0, tax, c, r, terminal)[1] > 0 for c in cases.values()):
            notes.append("Spending that funds the first year's growth is paid today: it is deducted from value "
                         "but falls before year 1 of the projection.")
        if no_growth is not None:
            notes.append("No-growth value is the latest after-tax operating profit held flat forever, less net debt "
                         "and other claims; growth value is the rest of the base case, including any margin change.")
    else:
        if not latest.equity or latest.equity <= 0:
            raise ValueError("The latest statement has no positive common equity, which this valuation starts from.")
        book = latest.equity

        def run(case: dict[str, Any]) -> tuple[float, float | None, list[dict[str, Any]]]:
            equity, rows = _project_equity(book, case, r, terminal)
            return equity, None, rows

        variable = "roe"
        past_roe = _roe_history(statements)
        history = (median(past_roe), "as the median of reported years") if past_roe else None
        flat = False
        roe = cases["base"]["roe"]
        # book + (roe - r) x book / r
        no_growth = book * roe / r / shares if roe > 0 else None
        if no_growth is not None:
            notes.append("No-growth value is book value plus the base-case excess return on today's book kept forever; "
                         "growth value is negative when the fade in that return outweighs growth.")

    results: dict[str, dict[str, Any]] = {}
    for name in _CASES:
        equity, ev, rows = run(cases[name])
        per_share = equity / shares
        if not math.isfinite(per_share):
            raise ValueError("These inputs give a value too large to calculate.")
        results[name] = {
            "value_per_share": per_share, "equity_value": equity, "enterprise_value": ev,
            "upside": per_share / price - 1 if price is not None else None, "projection": rows,
        }
    bear, base, bull = (results[name]["value_per_share"] for name in _CASES)
    total_weight = sum(c["weight"] for c in cases.values())
    weighted = sum(cases[name]["weight"] * results[name]["value_per_share"] for name in _CASES) / total_weight

    spread = uncertainty = position = None
    if not bear <= base <= bull:
        notes.append("The bear, base and bull values are not in ascending order, so range measures are left out.")
    else:
        if base > 0:
            spread = (bull - bear) / base
            uncertainty = ("low" if spread < 0.5 else "medium" if spread < 1.0
                           else "high" if spread < 1.75 else "very_high")
        if price is not None:
            position = "below_bear" if price < bear else "above_bull" if price > bull else "inside_range"

    return {
        "model": model,
        "currency": latest.currency,
        "price": price,
        "shares": shares,
        "discount_rate": r,
        "terminal_growth": terminal,
        "cases": results,
        "weighted_value": weighted,
        "weighted_upside": weighted / price - 1 if price is not None else None,
        "range_position": position,
        "spread": spread,
        "uncertainty": uncertainty,
        "implied": _implied(lambda x: run({**cases["base"], variable: x})[0] / shares,
                            price, variable, cases["base"][variable], history, flat=flat),
        "value_stack": None if no_growth is None else {
            "no_growth_value": no_growth,
            "growth_value": base - no_growth,
            "price": price,
            "price_for_growth": price - no_growth if price is not None else None,
        },
        "notes": notes,
    }
