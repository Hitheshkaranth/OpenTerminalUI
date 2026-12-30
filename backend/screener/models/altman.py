from __future__ import annotations

import math
from typing import Any

DESCRIPTION = "Altman Z-Score bankruptcy predictor"
FIELDS_REQUIRED = ["working_capital", "total_assets", "retained_earnings", "ebit", "market_cap", "total_liabilities", "sales"]
VISUALIZATION_CONFIG = {"type": "gauge", "zones": [1.81, 2.99]}


def _num(row: dict[str, Any], key: str) -> float | None:
    try:
        value = float(row.get(key))
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def compute(financials: dict[str, Any], **_: Any) -> dict[str, Any]:
    v = {key: _num(financials, key) for key in FIELDS_REQUIRED}
    # Zero assets or liabilities leave the ratios undefined, so they count as absent.
    missing = [k for k, x in v.items() if x is None or (k in ("total_assets", "total_liabilities") and x <= 0)]
    if missing:
        return {"value": None, "zone": None, "components": {}, "missing": missing}

    components = {
        "wc_ta": 1.2 * (v["working_capital"] / v["total_assets"]),
        "re_ta": 1.4 * (v["retained_earnings"] / v["total_assets"]),
        "ebit_ta": 3.3 * (v["ebit"] / v["total_assets"]),
        "mcap_tl": 0.6 * (v["market_cap"] / v["total_liabilities"]),
        "sales_ta": 1.0 * (v["sales"] / v["total_assets"]),
    }
    score = sum(components.values())
    zone = "safe" if score > 2.99 else "distress" if score < 1.81 else "grey"
    return {"value": round(score, 3), "zone": zone, "components": components, "missing": []}
