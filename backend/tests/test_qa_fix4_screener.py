from __future__ import annotations

import math

import pandas as pd

import backend.screener.engine as screener_engine
from backend.screener.engine import RunConfig, ScreenerEngine, _load_universe_symbols, resolve_market


def _run(monkeypatch, df: pd.DataFrame, query: str, universe: str = "nse_500", market: str = "IN", sort_by=None) -> dict:
    seen: dict = {}

    def _load(symbols):
        seen["symbols"] = symbols
        return df

    monkeypatch.setattr(screener_engine, "load_screener_df", _load)
    out = ScreenerEngine().run(RunConfig(query=query, universe=universe, market=market, limit=100, sort_by=sort_by))
    out["_symbols"] = seen.get("symbols")
    return out


def test_us_universe_wins_over_default_in_market() -> None:
    assert resolve_market("sp_500", "IN") == "US"
    assert resolve_market("nasdaq_100", None) == "US"
    assert resolve_market("nse_500", "US") == "IN"
    sp = _load_universe_symbols("sp_500", market=resolve_market("sp_500", "IN"))
    assert "AAPL" in sp and "RELIANCE" not in sp


def test_engine_loads_us_symbols_for_sp500_even_with_in_market(monkeypatch) -> None:
    df = pd.DataFrame([{"ticker": "AAPL", "market_cap": 3.0e12, "roe_pct": 150.0, "debt_equity": 1.5}])
    out = _run(monkeypatch, df, "Market Capitalization > 0", universe="sp_500", market="IN")
    assert "AAPL" in out["_symbols"]
    assert "HDFCBANK" not in out["_symbols"]


def test_missing_fundamentals_do_not_pass_quality_filters(monkeypatch) -> None:
    df = pd.DataFrame(
        [
            # Real data, passes.
            {"ticker": "GOOD", "market_cap": 5_000 * 1e7, "roe_pct": 25.0, "roce": 22.0, "debt_equity": 0.1},
            # No ROE/ROCE/D/E at all: must not be treated as ROE 18 / D/E 0.4.
            {"ticker": "BLANK", "market_cap": 9_000 * 1e7},
            # Micro cap (41 crore stored as raw rupees) fails "> 500" crore.
            {"ticker": "MICRO", "market_cap": 41 * 1e7, "roe_pct": 30.0, "roce": 30.0, "debt_equity": 0.0},
        ]
    )
    out = _run(monkeypatch, df, "ROE > 15 AND ROCE > 12 AND Debt to equity < 0.5 AND Market Capitalization > 500")
    tickers = [r["ticker"] for r in out["results"]]
    assert tickers == ["GOOD"]


def test_unknown_values_are_null_not_constants(monkeypatch) -> None:
    df = pd.DataFrame([{"ticker": "BLANK", "market_cap": 9_000 * 1e7}])
    out = _run(monkeypatch, df, "Market Capitalization > 0")
    row = out["results"][0]
    for key in ("roe", "roce", "debt_equity", "fcf", "piotroski_f_score", "dividend_yield"):
        assert row[key] is None, key
    for value in row.values():
        assert not (isinstance(value, float) and math.isnan(value))


def test_unknown_sort_field_ranks_by_market_cap(monkeypatch) -> None:
    df = pd.DataFrame(
        [
            {"ticker": "AAA", "market_cap": 1 * 1e9},
            {"ticker": "ZZZ", "market_cap": 9 * 1e12},
        ]
    )
    out = _run(monkeypatch, df, "Market Capitalization > 0", sort_by="composite_score")
    assert [r["ticker"] for r in out["results"]] == ["ZZZ", "AAA"]


def test_index_universe_is_capped_to_its_size(monkeypatch) -> None:
    df = pd.DataFrame([{"ticker": f"T{i}", "market_cap": float(i) * 1e9} for i in range(700)])
    out = _run(monkeypatch, df, "Market Capitalization > 0")
    assert out["total_results"] == 500
    assert out["results"][0]["ticker"] == "T699"
