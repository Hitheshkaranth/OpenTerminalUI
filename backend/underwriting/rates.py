"""Default discount and terminal growth rates, one definition for every valuation in the app.

Cost of equity uses the four risk groups in Morningstar's published methodology. Mapping beta to a
group, the INR premium and the terminal growth rates are this project's conventions; all are editable.
"""
from __future__ import annotations

import math
from typing import Any

_GROUPS = ((0.75, 0.075), (1.25, 0.09), (1.75, 0.11))  # beta below -> cost of equity (USD)
_HIGHEST = 0.135
_INR_PREMIUM = 0.03
_TERMINAL_GROWTH = {"INR": 0.05}
_DEFAULT_TERMINAL_GROWTH = 0.025


def default_rates(currency: str | None, beta: Any = None) -> tuple[float, float]:
    """(discount rate, terminal growth) as fractions. An unknown beta is treated as average risk."""
    try:
        b = float(beta)
    except (TypeError, ValueError):
        b = 1.0
    if not math.isfinite(b) or b <= 0:
        b = 1.0
    rate = next((r for limit, r in _GROUPS if b < limit), _HIGHEST)
    code = (currency or "").upper()
    if code == "INR":
        rate += _INR_PREMIUM
    return round(rate, 4), _TERMINAL_GROWTH.get(code, _DEFAULT_TERMINAL_GROWTH)
