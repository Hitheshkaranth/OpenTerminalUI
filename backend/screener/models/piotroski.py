from __future__ import annotations

from typing import Any

from backend.core.fundamental_scores import piotroski_f_score

DESCRIPTION = "Piotroski 9-point fundamental strength score"
FIELDS_REQUIRED = [
    "net_income",
    "operating_cash_flow",
    "roa",
    "roa_prev",
    "lt_debt_ratio",
    "lt_debt_ratio_prev",
    "current_ratio",
    "current_ratio_prev",
    "shares_outstanding",
    "shares_outstanding_prev",
    "gross_margin",
    "gross_margin_prev",
    "asset_turnover",
    "asset_turnover_prev",
]
VISUALIZATION_CONFIG = {"type": "scorecard_grid", "components": 9}


def compute(financials: dict[str, Any], **_: Any) -> dict[str, Any]:
    """A check with a missing input is None: neither passed nor failed."""
    checks = piotroski_f_score(financials)
    return {"value": checks["value"], "max": 9, "evaluated": checks["evaluated"], "components": checks["components"]}
