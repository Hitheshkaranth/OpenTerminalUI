"""Read-only fundamental underwriting summary for the agent."""
from __future__ import annotations

import logging
from typing import Any

from backend.agent.tools.envelope import err, ok
from backend.agent.tools.registry import ToolSpec
from backend.underwriting import service

logger = logging.getLogger(__name__)


def _compact(overview: dict[str, Any]) -> dict[str, Any]:
    checks, valuation = overview["checks"], overview["valuation"]
    out = {key: overview[key] for key in (
        "symbol", "price", "price_currency", "statement_currency", "fiscal_end", "financial", "flags",
        "assumptions", "valuation_unavailable_reason")}
    out["metrics"] = [{key: metric[key] for key in ("key", "value", "unit", "status", "period")}
                      for section in overview["sections"] for metric in section["metrics"]]
    out["checks"] = {key: checks[key] for key in ("passed", "evaluated", "total")} if checks else None
    out["valuation"] = {
        "currency": valuation["currency"],
        "value_per_share": {name: case["value_per_share"] for name, case in valuation["cases"].items()},
        "weighted_value": valuation["weighted_value"],
        "range_position": valuation["range_position"],
        "uncertainty": valuation["uncertainty"],
        "implied": valuation["implied"],
    } if valuation else None
    out["notes"] = [*overview["notes"], *(valuation["notes"] if valuation else [])]
    return out


async def get_underwriting(args: dict[str, Any]) -> dict[str, Any]:
    symbol = args.get("symbol")
    if not isinstance(symbol, str) or not symbol.strip() or len(symbol.strip()) > 64:
        return err("symbol must be a nonempty string of at most 64 characters.", code="bad_request")
    if args.get("as_of") is not None:
        return err("get_underwriting uses today's statements and price; it cannot answer for a past date.",
                   code="historical_unavailable")
    symbol = symbol.strip().upper()
    try:
        overview = await service.build_overview(symbol)
        provenance = overview["provenance"]
        if provenance["quality"] == "unavailable":
            return err(overview["valuation_unavailable_reason"] or "No statements are available.", code="no_data")
        return ok(_compact(overview), source=provenance["source"], quality=provenance["quality"],
                  as_of=provenance["as_of"], note=provenance["note"])
    except Exception as exc:  # noqa: BLE001 - agent tools must never raise
        # Provider errors can carry request URLs with keys, so only the type reaches the model.
        logger.warning("get_underwriting failed for %s", symbol, exc_info=True)
        return err(f"Underwriting is unavailable for {symbol} ({type(exc).__name__}).")


def underwriting_tool_specs() -> list[ToolSpec]:
    return [ToolSpec(
        name="get_underwriting",
        description="Get a company's fundamental underwriting from annual statements: returns on capital, earnings quality, "
                    "balance sheet and capital allocation metrics, diagnostic flags, Piotroski check counts, and bear/base/bull "
                    "per-share values with the assumptions behind them and what the current price implies. Metrics with unit "
                    "'fraction' are fractions (0.12 = 12%). A null value is missing or not applicable, never zero. Values follow "
                    "from the stated assumptions; they are analysis, not a forecast or a recommendation. Current data only.",
        parameters={"type": "object",
                    "properties": {"symbol": {"type": "string", "description": "Ticker/symbol, e.g. RELIANCE, AAPL."}},
                    "required": ["symbol"]},
        handler=get_underwriting, read_only=True)]
