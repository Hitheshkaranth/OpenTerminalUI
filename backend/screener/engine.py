from __future__ import annotations

import hashlib
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pandas as pd

from backend.services.materialized_store import load_screener_df
from .fields import has_field
from .filings_fields import NUMERIC_KEYS, STRING_KEYS, load_filings_fields
from .models import compute_many
from .parser import ParsedQuery, parse_query


def _elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000.0, 2)


@dataclass
class RunConfig:
    query: str
    universe: str = "nse_500"
    market: str = "IN"
    sort_by: str | None = None
    sort_order: str = "desc"
    limit: int = 100
    offset: int = 0
    include_sparklines: bool = True
    include_scores: list[str] | None = None


def _safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


US_UNIVERSES = frozenset({"sp_500", "nasdaq_100", "us_all"})
IN_UNIVERSES = frozenset({"nse_500", "nifty_500", "all_nse", "nifty_50", "bse_500"})
# Universes named after an index of N constituents are cut to the N largest
# names by market cap (the symbol files list every listed equity).
_UNIVERSE_SIZE = {"nse_500": 500, "nifty_500": 500, "bse_500": 500, "nifty_50": 50, "sp_500": 500, "nasdaq_100": 100}
# Unit the "Market Capitalization" field is expressed in for filters: crore
# (1e7) for India, millions (1e6) for the US. Stored values stay raw.
_MCAP_FILTER_DIVISOR = {"IN": 1e7, "US": 1e6}


def resolve_market(universe: str | None, market: str | None) -> str:
    """The universe decides the market when it names one (S&P 500 is always US)."""
    universe_key = (universe or "").strip().lower()
    if universe_key in US_UNIVERSES:
        return "US"
    if universe_key in IN_UNIVERSES:
        return "IN"
    return (market or "IN").strip().upper() or "IN"


def _load_universe_symbols(universe: str, market: str | None = None) -> list[str]:
    root = Path(__file__).resolve().parents[2]
    backend_root = Path(__file__).resolve().parents[1]
    market_key = (market or "").strip().upper()
    universe_key = universe.strip().lower()
    if market_key == "US" and universe_key not in US_UNIVERSES:
        universe_key = "us_all"
    mapping = {
        "nse_500": root / "data" / "nse_equity_symbols_eq.txt",
        "all_nse": root / "data" / "nse_equity_symbols_all.txt",
        "nifty_50": root / "data" / "sample_tickers.txt",
        "nifty_500": root / "data" / "nse_equity_symbols_eq.txt",
        "sp_500": backend_root / "data" / "us_sp500_symbols.txt",
        "nasdaq_100": backend_root / "data" / "us_nasdaq100_symbols.txt",
        "us_all": backend_root / "data" / "us_all_symbols.txt",
    }
    if universe_key == "us_all" and not mapping["us_all"].exists():
        symbols: set[str] = set()
        for file_path in [mapping["sp_500"], mapping["nasdaq_100"]]:
            if file_path.exists():
                symbols.update(
                    line.strip().upper()
                    for line in file_path.read_text(encoding="utf-8").splitlines()
                    if line.strip()
                )
        if symbols:
            return sorted(symbols)[:1500]
    path = mapping.get(universe_key, mapping["nse_500"])
    if path is None or not path.exists():
        if market_key == "US" or universe_key in {"sp_500", "nasdaq_100", "us_all"}:
            return ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META"]
        return ["RELIANCE", "TCS", "INFY", "HDFCBANK", "ICICIBANK", "ITC"]
    symbols = [line.strip().upper() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    return symbols[:1500]


def _enrich_columns(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        return df
    out = df.copy()
    def _series_or_default(name: str, default: float) -> pd.Series:
        if name in out.columns:
            return out[name]
        return pd.Series(default, index=out.index, dtype="float64")
    rename_map = {
        "ticker": "ticker",
        "company_name": "company",
        "pb_calc": "pb",
        "current_price": "price",
        "roe_pct": "roe",
        "roa_pct": "roa",
        "op_margin_pct": "opm",
        "net_margin_pct": "net_margin",
        "rev_growth_pct": "revenue_growth",
        "eps_growth_pct": "eps_growth",
    }
    out = out.rename(columns=rename_map)

    def _num_col(name: str) -> pd.Series:
        # Missing fundamentals stay NaN: a NaN never satisfies a comparison, so
        # unknown values are excluded from screens instead of silently passing.
        if name in out.columns:
            return pd.to_numeric(out[name], errors="coerce")
        return pd.Series(float("nan"), index=out.index, dtype="float64")

    out["roe"] = _num_col("roe")
    out["roce"] = _num_col("roce")
    out["debt_equity"] = _num_col("debt_equity")
    out["return_on_capital"] = _num_col("return_on_capital").fillna(out["roce"])
    out["market_uptrend"] = out.get("market_uptrend", True)
    pe = _num_col("pe")
    out["earnings_yield"] = pe.apply(lambda x: 100.0 / x if pd.notna(x) and x > 0 else float("nan"))
    out["price_1y_return"] = _num_col("price_1y_return")
    out["momentum"] = _num_col("momentum").fillna(out["price_1y_return"])
    out["fcf"] = _num_col("fcf")
    mcap = _num_col("market_cap")
    out["fcf_yield"] = out["fcf"] / mcap.where(mcap > 0) * 100.0
    # Weighted blend over the components that are actually known.
    weights = {"roe": 0.45, "roce": 0.35, "fcf_yield": 0.2}
    num = pd.Series(0.0, index=out.index)
    den = pd.Series(0.0, index=out.index)
    for col, w in weights.items():
        known = out[col].notna()
        num = num + out[col].fillna(0.0) * w
        den = den + known.astype(float) * w
    out["quality_score"] = (num / den.where(den > 0)).clip(lower=0, upper=100)
    out["quality"] = _num_col("quality").fillna(out["quality_score"])
    for numeric in [
        "market_cap",
        "pe",
        "pb",
        "ev_ebitda",
        "revenue_growth",
        "eps_growth",
        "peg",
        "current_ratio",
        "promoter_holding",
        "fii_holding_change_qoq",
        "dii_holding_change_qoq",
        "dividend_yield",
        "payout_ratio",
        "rsi",
        "volume",
        "avg_volume_20",
        "delivery_pct",
        "value_score",
        "piotroski_f_score",
        "altman_z_score",
    ]:
        out[numeric] = _num_col(numeric)
    return out


def _unavailable_filter_fields(df: pd.DataFrame, filter_expr: str) -> list[str]:
    if df.empty or not filter_expr:
        return []
    from .fields import list_fields

    labels = {item.get("key"): item.get("label") for item in list_fields()}
    out: list[str] = []
    for ident in dict.fromkeys(re.findall(r"[A-Za-z_][A-Za-z0-9_]*", filter_expr)):
        if ident in {"and", "or", "not", "in", "True", "False"} or ident not in df.columns:
            continue
        if pd.to_numeric(df[ident], errors="coerce").notna().sum() == 0 and df[ident].isna().all():
            out.append(str(labels.get(ident) or ident))
    return out


def _json_safe(value: Any) -> Any:
    if isinstance(value, float) and value != value:  # NaN
        return None
    return value


def _inject_filings_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Merge filings-intelligence fields into the screen DataFrame.

    Growth/headwind/net scores, stance, adverse-regulatory flag, the latest
    order-book KPI and (when cheaply available) implied growth are sourced from
    the filings DB and merged as columns so a screen can filter/sort on them.
    Best-effort: any lookup problem is swallowed and leaves the frame with the
    numeric columns set to NaN and the stance column to None — never a 0, so
    symbols without filings analysis are excluded from numeric comparisons.
    """
    if df is None or df.empty or "ticker" not in df.columns:
        return df

    tickers = df["ticker"].astype(str).str.strip()
    symbols = sorted({str(t).upper() for t in tickers if str(t).strip() not in ("", "nan", "none")})
    if not symbols:
        return df

    try:
        from backend.shared.db import SessionLocal

        session = SessionLocal()
        try:
            values = load_filings_fields(session, symbols)
        finally:
            session.close()
    except Exception:
        return df

    def _fields_for(ticker: str) -> dict:
        return values.get(str(ticker).upper()) or {}

    for key in NUMERIC_KEYS:
        df[key] = pd.to_numeric([_fields_for(t).get(key) for t in tickers], errors="coerce")
    for key in STRING_KEYS:
        df[key] = [_fields_for(t).get(key) for t in tickers]
    return df


def _make_sparkline(seed: str, base: float) -> list[float]:
    h = hashlib.md5(seed.encode("utf-8")).hexdigest()
    points: list[float] = []
    current = base if base > 0 else 100.0
    for idx in range(20):
        part = int(h[(idx % 16) * 2 : (idx % 16) * 2 + 2], 16)
        drift = (part / 255.0 - 0.5) * 0.06
        current = max(current * (1 + drift), 1.0)
        points.append(round(current, 2))
    return points


class ScreenerEngine:
    def __init__(self) -> None:
        self._cache: dict[str, dict[str, Any]] = {}

    def _load_data(self, universe: str, market: str = "IN") -> pd.DataFrame:
        universe_symbols = _load_universe_symbols(universe, market=market)
        raw = load_screener_df(universe_symbols)
        if not raw.empty and "market" in raw.columns:
            # Tickers collide across markets (HAL is Halliburton in the US and
            # Hindustan Aeronautics on NSE); keep rows stored for this market.
            row_market = raw["market"].astype(str).str.upper()
            raw = raw[raw["market"].isna() | (row_market == market) | (row_market == "")]
        size = _UNIVERSE_SIZE.get(str(universe).strip().lower())
        if size and not raw.empty and "market_cap" in raw.columns:
            mcap = pd.to_numeric(raw["market_cap"], errors="coerce")
            raw = raw.loc[mcap.nlargest(size).index]
        enriched = _enrich_columns(raw)
        _inject_filings_columns(enriched)
        return enriched

    def _apply_filter(self, df: pd.DataFrame, parsed: ParsedQuery, market: str = "IN") -> pd.DataFrame:
        if df.empty or not parsed.filter_expr.strip():
            return df
        # Thresholds for market cap are written in crore (IN) / millions (US),
        # but the stored value is in raw currency units.
        view = df
        divisor = _MCAP_FILTER_DIVISOR.get(market)
        if divisor and "market_cap" in df.columns:
            view = df.copy()
            view["market_cap"] = pd.to_numeric(view["market_cap"], errors="coerce") / divisor
        try:
            matched = view.query(parsed.filter_expr, engine="python")
        except Exception as exc:
            raise ValueError(f"Invalid screener expression: {exc}") from exc
        return df.loc[matched.index]

    def _sort(self, df: pd.DataFrame, sort_by: str | None, sort_order: str) -> pd.DataFrame:
        if df.empty:
            return df
        field = sort_by
        if not field or field not in df.columns:
            # Unknown/absent sort fields fall back to the largest names first
            # rather than leaving the rows in storage (alphabetical) order.
            return df.sort_values("market_cap", ascending=False, na_position="last")
        return df.sort_values(field, ascending=(sort_order.lower() == "asc"), na_position="last")

    def _build_viz(self, df: pd.DataFrame) -> dict[str, Any]:
        if df.empty:
            return {"scatter_pe_roe": {"data": []}, "sector_treemap": {"data": []}, "roe_histogram": {"bins": [], "counts": []}}
        scatter = [
            {
                "ticker": row.get("ticker"),
                "x": _safe_float(row.get("pe")),
                "y": _safe_float(row.get("roe")),
                "size": _safe_float(row.get("market_cap")),
            }
            for _, row in df.head(400).iterrows()
            if pd.notna(row.get("pe")) and pd.notna(row.get("roe"))
        ]
        grouped = df if "sector" in df.columns else df.assign(sector=None)
        sector_df = grouped.groupby("sector", dropna=False, as_index=False).agg(market_cap=("market_cap", "sum"), roe=("roe", "mean"))
        known_roe = pd.to_numeric(df["roe"], errors="coerce").dropna()
        bins: list[float] = []
        counts: list[int] = []
        if not known_roe.empty:
            binned, hist_edges = pd.cut(known_roe, bins=12, retbins=True)
            hist_counts = binned.value_counts(sort=False)
            bins = [round(float(edge), 2) for edge in hist_edges.tolist()]
            counts = [int(v) for v in hist_counts.values]

        def _round_or_none(value: Any) -> float | None:
            return round(float(value), 2) if pd.notna(value) else None

        return {
            "scatter_pe_roe": {"data": scatter, "x_field": "pe", "y_field": "roe", "size_field": "market_cap"},
            "sector_treemap": {
                "data": [
                    {"name": str(row["sector"] or "Unknown"), "value": _round_or_none(row["market_cap"]), "roe": _round_or_none(row["roe"])}
                    for _, row in sector_df.iterrows()
                ]
            },
            "roe_histogram": {"bins": bins, "counts": counts},
        }

    def run(self, config: RunConfig) -> dict[str, Any]:
        started = time.perf_counter()
        parsed = parse_query(config.query)
        parsed_sort = config.sort_by or parsed.sort_by
        parsed_order = config.sort_order or parsed.sort_order
        parsed_limit = config.limit or parsed.limit or 100

        market = resolve_market(config.universe, config.market)
        cache_key = f"{market}|{config.universe}|{parsed.normalized}|{parsed_sort}|{parsed_order}|{parsed_limit}|{config.offset}|{','.join(config.include_scores or [])}"
        if cache_key in self._cache:
            # Shallow copy: callers (e.g. column trimming) must not mutate the cached entry.
            return {**self._cache[cache_key], "execution_time_ms": _elapsed_ms(started)}

        data = self._load_data(config.universe, market=market)
        unavailable = _unavailable_filter_fields(data, parsed.filter_expr)
        filtered = self._apply_filter(data, parsed, market=market)
        sorted_df = self._sort(filtered, parsed_sort, parsed_order)
        total = int(len(sorted_df))
        paged = sorted_df.iloc[config.offset : config.offset + parsed_limit].copy()

        scores_requested = config.include_scores or ["piotroski", "altman", "greenblatt", "buffett", "multi_factor"]
        rows: list[dict[str, Any]] = []
        for _, row in paged.iterrows():
            payload = {key: _json_safe(value) for key, value in row.to_dict().items()}
            if config.include_sparklines:
                payload["sparkline_price_1y"] = _make_sparkline(str(payload.get("ticker", "X")), _safe_float(payload.get("price") or 100.0))
                payload["sparkline_revenue_5y"] = _make_sparkline(f"{payload.get('ticker', 'X')}_rev", max(_safe_float(payload.get("revenue_growth") or 20.0), 1.0))
            payload["scores"] = compute_many(scores_requested, payload)
            rows.append(payload)

        output = {
            "total_results": total,
            "query_parsed": parsed.normalized,
            "execution_time_ms": 0,
            "results": rows,
            "viz_data": self._build_viz(sorted_df),
            "market": market,
            # Filter fields with no data for any stock in the universe; such a
            # filter can never match, which the UI explains instead of a bare 0.
            "unavailable_fields": unavailable,
        }
        self._cache[cache_key] = output
        if len(self._cache) > 256:
            self._cache.pop(next(iter(self._cache)))
        return {**output, "execution_time_ms": _elapsed_ms(started)}
