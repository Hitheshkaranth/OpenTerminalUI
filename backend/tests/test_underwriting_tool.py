from __future__ import annotations

import asyncio
import json
from copy import deepcopy

import pytest

from backend.agent.tools import underwriting_tools
from backend.agent.tools.historical_tools import build_historical_registry
from backend.agent.tools.market_tools import build_default_registry

PROJECTION = [{"year": y, "stage": "explicit", "growth": 0.1} for y in range(1, 16)]
OVERVIEW = {
    "symbol": "AAPL", "price": 150.0, "price_currency": "USD", "statement_currency": "USD", "market_cap": 1e12,
    "fiscal_end": "2025-09-30", "periods": ["2024-09-30", "2025-09-30"], "financial": False,
    "sections": [{"key": "returns", "title": "Returns", "metrics": [
        {"key": "roic", "label": "ROIC", "value": 0.29, "unit": "fraction", "series": [{"period": "2025-09-30", "value": 0.29}],
         "status": "ok", "missing": [], "formula": "NOPAT / IC", "source": "yahoo", "period": "2025-09-30", "note": None},
        {"key": "roe", "label": "ROE", "value": None, "unit": "fraction", "series": [], "status": "missing",
         "missing": ["equity"], "formula": "NI / equity", "source": "yahoo", "period": "2025-09-30", "note": None}]}],
    "checks": {"passed": 6, "evaluated": 8, "total": 9, "items": [{"key": "roa"}]},
    "cash_use": [{"period": "2025-09-30"}],
    "flags": [{"key": "accruals", "section": "earnings_quality", "severity": "warn", "text": "Accruals rose"}],
    "assumptions": {"model": "fcff", "discount_rate": 0.09, "terminal_growth": 0.03, "cases": {}},
    "valuation": {"model": "fcff", "currency": "USD", "price": 150.0,
                  "cases": {name: {"value_per_share": v, "projection": PROJECTION} for name, v in
                            (("bear", 100.0), ("base", 140.0), ("bull", 190.0))},
                  "weighted_value": 142.5, "range_position": "inside_range", "uncertainty": "medium",
                  "implied": {"variable": "growth", "value": 0.11, "base": 0.1, "history": 0.07, "status": "solved", "text": "x"},
                  "notes": ["Tax rate assumed"]},
    "valuation_unavailable_reason": None, "notes": ["Only 4 fiscal years"],
    "provenance": {"source": "yahoo", "quality": "delayed", "as_of": "2025-09-30", "note": "Annual statements"},
}


def call(monkeypatch, result, args=None):
    seen = []

    async def build(symbol):
        seen.append(symbol)
        if isinstance(result, Exception):
            raise result
        return deepcopy(result)

    monkeypatch.setattr(underwriting_tools.service, "build_overview", build)
    out = asyncio.run(build_default_registry().execute("get_underwriting", {"symbol": " aapl "} if args is None else args))
    return out, seen


def test_compact_envelope(monkeypatch):
    out, seen = call(monkeypatch, OVERVIEW)
    assert seen == ["AAPL"] and out["ok"] is True
    data = out["data"]
    assert data["metrics"] == [
        {"key": "roic", "value": 0.29, "unit": "fraction", "status": "ok", "period": "2025-09-30"},
        {"key": "roe", "value": None, "unit": "fraction", "status": "missing", "period": "2025-09-30"}]
    assert data["checks"] == {"passed": 6, "evaluated": 8, "total": 9}
    assert data["valuation"]["value_per_share"] == {"bear": 100.0, "base": 140.0, "bull": 190.0}
    assert data["valuation"]["implied"]["value"] == 0.11
    assert data["flags"] == OVERVIEW["flags"] and data["assumptions"] == OVERVIEW["assumptions"]
    assert data["notes"] == ["Only 4 fiscal years", "Tax rate assumed"]
    assert (out["provenance"]["source"], out["provenance"]["quality"], out["provenance"]["as_of"]) == ("yahoo", "delayed", "2025-09-30")
    text = json.dumps(out)
    assert "projection" not in text and "series" not in text


def test_missing_valuation_and_checks_stay_null(monkeypatch):
    out, _ = call(monkeypatch, {**OVERVIEW, "valuation": None, "checks": None, "assumptions": None,
                                "valuation_unavailable_reason": "No positive earnings"})
    assert out["data"]["valuation"] is None and out["data"]["checks"] is None
    assert out["data"]["valuation_unavailable_reason"] == "No positive earnings"


def test_failures_are_err_envelopes(monkeypatch):
    out, _ = call(monkeypatch, RuntimeError("https://provider/?apikey=SECRET"))
    assert out["ok"] is False and "SECRET" not in json.dumps(out)
    empty = {**OVERVIEW, "sections": [], "valuation": None, "valuation_unavailable_reason": "No annual statements",
             "provenance": {"source": "none", "quality": "unavailable", "as_of": None, "note": None}}
    out, _ = call(monkeypatch, empty)
    assert out["error"] == {"code": "no_data", "message": "No annual statements"}


@pytest.mark.parametrize("args,code", [({}, "bad_request"), ({"symbol": " "}, "bad_request"), ({"symbol": 5}, "bad_request"),
                                       ({"symbol": "AAPL", "as_of": "2024-01-01"}, "historical_unavailable")])
def test_bad_arguments_never_reach_the_provider(monkeypatch, args, code):
    out, seen = call(monkeypatch, OVERVIEW, args)
    assert out["error"]["code"] == code and seen == []


def test_read_only_and_absent_from_historical_runs():
    registry = build_default_registry().filtered(allow_writes=False)
    spec = registry.get("get_underwriting")
    assert spec.read_only is True and spec.write_class == "none"
    assert "get_underwriting" not in build_historical_registry("2025-01-31").names()
