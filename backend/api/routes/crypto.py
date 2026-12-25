from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import math
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from backend.api.deps import cache_instance, get_unified_fetcher
from backend.api.routes.chart import _parse_yahoo_chart
from backend.core.crypto_adapter import CryptoAdapter
from backend.core.models import ChartResponse, OhlcvPoint
from backend.core.ttl_policy import market_open_now, ttl_seconds
from backend.services.crypto_market_service import CryptoMarketService

router = APIRouter()
market_service = CryptoMarketService()

_SECTOR_WEIGHTS: dict[str, dict[str, float]] = {
    "L1": {"BTC-USD": 0.65, "ETH-USD": 0.35},
    "DeFi": {"UNI-USD": 0.5, "AAVE-USD": 0.5},
    "Memes": {"DOGE-USD": 0.55, "SHIB-USD": 0.45},
    "AI": {"RNDR-USD": 0.6, "FET-USD": 0.4},
    "Gaming": {"IMX-USD": 0.5, "GALA-USD": 0.5},
    "RWA": {"ONDO-USD": 0.5, "MKR-USD": 0.5},
}

_CRYPTO_META: dict[str, dict[str, str]] = {
    "BTC-USD": {"id": "bitcoin", "name": "Bitcoin", "sector": "L1"},
    "ETH-USD": {"id": "ethereum", "name": "Ethereum", "sector": "L1"},
    "SOL-USD": {"id": "solana", "name": "Solana", "sector": "L1"},
    "BNB-USD": {"id": "binancecoin", "name": "BNB", "sector": "L1"},
    "XRP-USD": {"id": "xrp", "name": "XRP", "sector": "L1"},
    "UNI-USD": {"id": "uniswap", "name": "Uniswap", "sector": "DeFi"},
    "AAVE-USD": {"id": "aave", "name": "Aave", "sector": "DeFi"},
    "DOGE-USD": {"id": "dogecoin", "name": "Dogecoin", "sector": "Memes"},
    "SHIB-USD": {"id": "shiba-inu", "name": "Shiba Inu", "sector": "Memes"},
    "RNDR-USD": {"id": "render-token", "name": "Render", "sector": "AI"},
    "FET-USD": {"id": "fetch-ai", "name": "Fetch.ai", "sector": "AI"},
    "IMX-USD": {"id": "immutable-x", "name": "Immutable", "sector": "Gaming"},
    "GALA-USD": {"id": "gala", "name": "Gala", "sector": "Gaming"},
    "ONDO-USD": {"id": "ondo-finance", "name": "Ondo", "sector": "RWA"},
    "MKR-USD": {"id": "maker", "name": "Maker", "sector": "RWA"},
    "XNO-USD": {"id": "nano", "name": "Nano", "sector": "L1"},
}


@dataclass
class _Row:
    symbol: str
    name: str
    price: float
    change_24h: float
    volume_24h: float
    market_cap: float
    sector: str


class CryptoMarketRow(BaseModel):
    symbol: str
    name: str
    price: float
    change_24h: float
    volume_24h: float
    market_cap: float
    sector: str


class CryptoMarketsResponse(BaseModel):
    items: list[CryptoMarketRow]
    count: int
    ts: str


class CryptoMoverRow(BaseModel):
    symbol: str
    name: str
    price: float
    change_24h: float
    volume_24h: float
    market_cap: float


class CryptoMoversResponse(BaseModel):
    metric: str
    items: list[CryptoMoverRow]
    ts: str


class CryptoDominanceResponse(BaseModel):
    btc_pct: float
    eth_pct: float
    others_pct: float
    total_market_cap: float
    ts: str


class CryptoIndexResponse(BaseModel):
    index_name: str
    top_n: int
    component_count: int
    index_value: float
    change_24h: float
    total_market_cap: float
    ts: str


class CryptoSectorComponent(BaseModel):
    symbol: str
    name: str
    weight: float


class CryptoSectorRow(BaseModel):
    sector: str
    change_24h: float
    market_cap: float
    components: list[CryptoSectorComponent]


class CryptoSectorsResponse(BaseModel):
    items: list[CryptoSectorRow]
    ts: str


class CryptoHeatmapRow(BaseModel):
    symbol: str
    name: str
    sector: str
    price: float
    change_24h: float
    market_cap: float
    depth_bid_notional: float
    depth_ask_notional: float
    depth_imbalance: float
    bucket: str


class CryptoHeatmapResponse(BaseModel):
    items: list[CryptoHeatmapRow]
    ts: str


class CryptoDerivativesRow(BaseModel):
    symbol: str
    funding_rate_8h: float
    open_interest_usd: float
    long_liquidations_24h: float
    short_liquidations_24h: float
    liquidations_24h: float
    updated_at: str


class CryptoDerivativesTotals(BaseModel):
    open_interest_usd: float
    long_liquidations_24h: float
    short_liquidations_24h: float
    liquidations_24h: float


class CryptoDerivativesResponse(BaseModel):
    items: list[CryptoDerivativesRow]
    totals: CryptoDerivativesTotals
    # "estimated": derived from spot market data; "binance": Binance USD-M futures.
    source: str = "estimated"
    # With source "binance": liquidations are counted from this time (at most 24 h back).
    liquidations_since: str | None = None
    ts: str


class CryptoDefiHeadline(BaseModel):
    tvl_usd: float
    dex_volume_24h: float
    lending_borrowed_usd: float
    defi_change_24h: float


class CryptoDefiProtocol(BaseModel):
    symbol: str
    name: str
    price: float
    change_24h: float
    market_cap: float
    dominance_pct: float
    tvl_proxy_usd: float


class CryptoDefiResponse(BaseModel):
    headline: CryptoDefiHeadline
    protocols: list[CryptoDefiProtocol]
    ts: str


class CryptoCorrelationResponse(BaseModel):
    symbols: list[str]
    window: int
    matrix: list[list[float]]
    ts: str


class CryptoCoinDetailResponse(BaseModel):
    symbol: str
    name: str
    sector: str
    price: float
    change_24h: float
    volume_24h: float
    market_cap: float
    high_24h: float
    low_24h: float
    sparkline: list[float]
    ts: str


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _f(v: Any, default: float = 0.0) -> float:
    try:
        out = float(v)
        if out != out:
            return default
        return out
    except Exception:
        return default


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def _is_rate_limited_error(exc: Exception) -> bool:
    text = str(exc).lower()
    return "429" in text or "rate limit" in text or "too many requests" in text


def _depth_bucket(change_24h: float) -> str:
    if change_24h >= 5.0:
        return "surge"
    if change_24h >= 2.0:
        return "bullish"
    if change_24h >= 0.5:
        return "up"
    if change_24h <= -5.0:
        return "flush"
    if change_24h <= -2.0:
        return "bearish"
    if change_24h <= -0.5:
        return "down"
    return "flat"


def _synthetic_returns(symbol: str, change_24h: float, window: int) -> list[float]:
    seed = sum(ord(c) for c in symbol) % 17
    drift = _clamp(change_24h / 2400.0, -0.03, 0.03)
    out: list[float] = []
    for i in range(max(2, window)):
        wave = math.sin((i + seed) * 0.45) * 0.004
        phase = math.cos((i + 3 + seed) * 0.19) * 0.0025
        out.append(_clamp(drift + wave + phase, -0.09, 0.09))
    return out


def _corr(a: list[float], b: list[float]) -> float:
    n = min(len(a), len(b))
    if n < 2:
        return 0.0
    aa = a[-n:]
    bb = b[-n:]
    mean_a = sum(aa) / n
    mean_b = sum(bb) / n
    cov = sum((x - mean_a) * (y - mean_b) for x, y in zip(aa, bb))
    var_a = sum((x - mean_a) ** 2 for x in aa)
    var_b = sum((y - mean_b) ** 2 for y in bb)
    if var_a <= 0.0 or var_b <= 0.0:
        return 0.0
    raw = cov / math.sqrt(var_a * var_b)
    return _clamp(raw, -1.0, 1.0)


async def _load_rows(limit: int = 100) -> list[_Row]:
    capped_limit = max(1, min(300, limit))
    symbols = list(_CRYPTO_META.keys())[:capped_limit]
    cache_key = cache_instance.build_key("crypto_quotes", "universe", {"limit": capped_limit})
    stale_key = cache_instance.build_key("crypto_quotes", "universe_stale", {"limit": capped_limit})
    cached = await cache_instance.get(cache_key)
    if isinstance(cached, list):
        rows: list[_Row] = []
        for item in cached:
            if not isinstance(item, dict):
                continue
            rows.append(
                _Row(
                    symbol=str(item.get("symbol") or ""),
                    name=str(item.get("name") or ""),
                    price=_f(item.get("price")),
                    change_24h=_f(item.get("change_24h")),
                    volume_24h=_f(item.get("volume_24h")),
                    market_cap=_f(item.get("market_cap")),
                    sector=str(item.get("sector") or "Other"),
                )
            )
        if rows:
            return rows

    try:
        fetcher = await get_unified_fetcher()
        quotes = await fetcher.yahoo.get_quotes(symbols)
    except Exception as exc:
        stale = await cache_instance.get(stale_key)
        if isinstance(stale, list):
            rows: list[_Row] = []
            for item in stale:
                if not isinstance(item, dict):
                    continue
                rows.append(
                    _Row(
                        symbol=str(item.get("symbol") or ""),
                        name=str(item.get("name") or ""),
                        price=_f(item.get("price")),
                        change_24h=_f(item.get("change_24h")),
                        volume_24h=_f(item.get("volume_24h")),
                        market_cap=_f(item.get("market_cap")),
                        sector=str(item.get("sector") or "Other"),
                    )
                )
            if rows:
                return rows
        if _is_rate_limited_error(exc):
            return []
        raise
    by_symbol = {(str(x.get("symbol") or "").upper()): x for x in quotes if isinstance(x, dict)}

    rows: list[_Row] = []
    for sym in symbols:
        q = by_symbol.get(sym, {})
        meta = _CRYPTO_META.get(sym, {})
        price = _f(q.get("regularMarketPrice"))
        if price <= 0:
            continue
        change_pct = _f(q.get("regularMarketChangePercent"))
        volume = _f(q.get("regularMarketVolume"))
        # Yahoo's regularMarketVolume for crypto pairs is already quoted in USD, so
        # price * volume is meaningless as a cap. Use Yahoo's reported marketCap;
        # leave it at 0 (unknown) rather than inventing a proxy.
        market_cap = max(_f(q.get("marketCap")), 0.0)
        rows.append(
            _Row(
                symbol=sym,
                name=str(meta.get("name") or sym),
                price=price,
                change_24h=change_pct,
                volume_24h=volume,
                market_cap=market_cap,
                sector=str(meta.get("sector") or "Other"),
            )
        )

    payload = [
        {
            "symbol": row.symbol,
            "name": row.name,
            "price": row.price,
            "change_24h": row.change_24h,
            "volume_24h": row.volume_24h,
            "market_cap": row.market_cap,
            "sector": row.sector,
        }
        for row in rows
    ]
    ttl = ttl_seconds("crypto", market_open_now())
    await cache_instance.set(cache_key, payload, ttl=ttl)
    await cache_instance.set(stale_key, payload, ttl=max(ttl * 6, ttl))
    return rows


async def _returns_from_charts(symbol: str, window: int) -> list[float]:
    fetcher = await get_unified_fetcher()
    payload = await fetcher.yahoo.get_chart(symbol, range_str="6mo", interval="1d")
    hist = _parse_yahoo_chart(payload if isinstance(payload, dict) else {})
    if hist.empty:
        return []

    closes = [float(v) for v in hist["Close"].tolist() if v is not None]
    if len(closes) < 2:
        return []

    rets: list[float] = []
    prev = closes[0]
    for cur in closes[1:]:
        if prev <= 0:
            prev = cur
            continue
        rets.append((cur - prev) / prev)
        prev = cur
    return rets[-max(2, window) :]


@router.get("/v1/crypto/search")
async def search_crypto(q: str = Query(default=""), limit: int = Query(default=20, ge=1, le=100)):
    fetcher = await get_unified_fetcher()
    adapter = CryptoAdapter(fetcher.yahoo)
    return {"items": adapter.search(q, limit=limit)}


@router.get("/v1/crypto/candles", response_model=ChartResponse)
async def crypto_candles(
    symbol: str = Query(...),
    interval: str = Query(default="1d"),
    range: str = Query(default="1y"),
) -> ChartResponse:
    fetcher = await get_unified_fetcher()
    adapter = CryptoAdapter(fetcher.yahoo)
    payload = await adapter.candles(symbol=symbol, interval=interval, range_str=range)
    hist = _parse_yahoo_chart(payload if isinstance(payload, dict) else {})
    if hist.empty:
        raise HTTPException(status_code=404, detail="No crypto candle data available")

    rows: list[OhlcvPoint] = []
    for idx, row in hist.iterrows():
        rows.append(
            OhlcvPoint(
                t=int(idx.timestamp()),
                o=float(row["Open"]),
                h=float(row["High"]),
                l=float(row["Low"]),
                c=float(row["Close"]),
                v=float(row.get("Volume", 0) or 0),
            )
        )
    return ChartResponse(ticker=symbol.upper(), interval=interval, currency="USD", data=rows)


@router.get("/v1/crypto/markets", response_model=CryptoMarketsResponse)
async def crypto_markets(
    limit: int = Query(default=50, ge=1, le=300),
    q: str = Query(default=""),
    sector: str = Query(default=""),
    sort_by: str = Query(default="market_cap"),
    sort_order: str = Query(default="desc"),
) -> CryptoMarketsResponse:
    rows = await _load_rows(limit=limit)
    query_term = (q if isinstance(q, str) else "").strip().lower()
    if query_term:
        rows = [r for r in rows if query_term in r.symbol.lower() or query_term in r.name.lower()]

    sector_term = (sector if isinstance(sector, str) else "").strip().lower()
    if sector_term:
        rows = [r for r in rows if r.sector.lower() == sector_term]

    sort_key = (sort_by if isinstance(sort_by, str) else "market_cap").strip().lower()
    if sort_key not in {"market_cap", "volume_24h", "change_24h", "price", "symbol"}:
        sort_key = "market_cap"
    reverse = (sort_order if isinstance(sort_order, str) else "desc").strip().lower() != "asc"
    rows.sort(key=lambda x: getattr(x, sort_key), reverse=reverse)

    return {
        "items": [
            {
                "symbol": r.symbol,
                "name": r.name,
                "price": r.price,
                "change_24h": r.change_24h,
                "volume_24h": r.volume_24h,
                "market_cap": r.market_cap,
                "sector": r.sector,
            }
            for r in rows[:limit]
        ],
        "count": min(limit, len(rows)),
        "ts": _now_iso(),
    }


@router.get("/v1/crypto/movers/{metric}", response_model=CryptoMoversResponse)
async def crypto_movers(metric: str, limit: int = Query(default=20, ge=1, le=100)) -> dict[str, Any]:
    metric_key = (metric or "change_24h").strip().lower()
    rows = await _load_rows(limit=300)

    if metric_key in {"gainers", "change_24h"}:
        rows.sort(key=lambda x: x.change_24h, reverse=True)
    elif metric_key == "losers":
        rows.sort(key=lambda x: x.change_24h)
    elif metric_key in {"volume", "volume_24h"}:
        rows.sort(key=lambda x: x.volume_24h, reverse=True)
    elif metric_key in {"market_cap", "cap"}:
        rows.sort(key=lambda x: x.market_cap, reverse=True)
    else:
        raise HTTPException(status_code=400, detail="Unsupported movers metric")

    return {
        "metric": metric_key,
        "items": [
            {
                "symbol": r.symbol,
                "name": r.name,
                "price": r.price,
                "change_24h": r.change_24h,
                "volume_24h": r.volume_24h,
                "market_cap": r.market_cap,
            }
            for r in rows[:limit]
        ],
        "ts": _now_iso(),
    }


@router.get("/v1/crypto/dominance", response_model=CryptoDominanceResponse)
async def crypto_dominance() -> CryptoDominanceResponse:
    rows = await _load_rows(limit=300)
    total_cap = sum(r.market_cap for r in rows) or 1.0
    cap_by_symbol = {r.symbol: r.market_cap for r in rows}
    btc = cap_by_symbol.get("BTC-USD", 0.0)
    eth = cap_by_symbol.get("ETH-USD", 0.0)
    others = max(0.0, total_cap - btc - eth)
    return {
        "btc_pct": (btc / total_cap) * 100.0,
        "eth_pct": (eth / total_cap) * 100.0,
        "others_pct": (others / total_cap) * 100.0,
        "total_market_cap": total_cap,
        "ts": _now_iso(),
    }


@router.get("/v1/crypto/index", response_model=CryptoIndexResponse)
async def crypto_index(top_n: int = Query(default=10, ge=1, le=100)) -> CryptoIndexResponse:
    rows = await _load_rows(limit=300)
    rows.sort(key=lambda x: x.market_cap, reverse=True)
    top = rows[:top_n]
    total_cap = sum(r.market_cap for r in top) or 1.0
    weighted_change = sum((r.market_cap / total_cap) * r.change_24h for r in top)
    index_value = 1000.0 * (1.0 + weighted_change / 100.0)
    return {
        "index_name": "OTUI Crypto Market Cap Index",
        "top_n": top_n,
        "component_count": len(top),
        "index_value": index_value,
        "change_24h": weighted_change,
        "total_market_cap": total_cap,
        "ts": _now_iso(),
    }


@router.get("/v1/crypto/sectors", response_model=CryptoSectorsResponse)
async def crypto_sectors() -> CryptoSectorsResponse:
    rows = await _load_rows(limit=300)
    row_by_symbol = {r.symbol: r for r in rows}
    items: list[dict[str, Any]] = []

    for sector, weights in _SECTOR_WEIGHTS.items():
        total_w = sum(weights.values()) or 1.0
        change = 0.0
        cap = 0.0
        components: list[dict[str, Any]] = []
        for symbol, w in weights.items():
            row = row_by_symbol.get(symbol)
            if row is None:
                continue
            weight = w / total_w
            change += row.change_24h * weight
            cap += row.market_cap
            components.append({"symbol": row.symbol, "name": row.name, "weight": weight})
        items.append(
            {
                "sector": sector,
                "change_24h": change,
                "market_cap": cap,
                "components": components,
            }
        )

    return {"items": items, "ts": _now_iso()}


@router.get("/v1/crypto/heatmap", response_model=CryptoHeatmapResponse)
async def crypto_heatmap(limit: int = Query(default=80, ge=1, le=200)) -> CryptoHeatmapResponse:
    rows = await _load_rows(limit=max(60, limit))
    rows.sort(key=lambda x: x.market_cap, reverse=True)
    items: list[dict[str, Any]] = []
    for row in rows[:limit]:
        depth_bid = max(1.0, row.volume_24h * row.price * (1.0 + max(0.0, row.change_24h) / 100.0))
        depth_ask = max(1.0, row.volume_24h * row.price * (1.0 + max(0.0, -row.change_24h) / 100.0))
        imbalance = _clamp((depth_bid - depth_ask) / (depth_bid + depth_ask), -1.0, 1.0)
        items.append(
            {
                "symbol": row.symbol,
                "name": row.name,
                "sector": row.sector,
                "price": row.price,
                "change_24h": row.change_24h,
                "market_cap": row.market_cap,
                "depth_bid_notional": depth_bid,
                "depth_ask_notional": depth_ask,
                "depth_imbalance": imbalance,
                "bucket": _depth_bucket(row.change_24h),
            }
        )
    return {"items": items, "ts": _now_iso()}


# Perpetual open interest typically sits around 1-3% of a coin's market cap, and a
# day's liquidations are a small fraction of open interest that grows with volatility.
_EST_OI_TO_MARKET_CAP = 0.02
_EST_OI_TO_VOLUME = 0.5
_EST_LIQ_BASE_RATIO = 0.002
_EST_LIQ_PER_PCT_MOVE = 0.003
_EST_LIQ_MAX_RATIO = 0.05


def _estimate_derivatives_row(row: Any, updated_at: str) -> dict[str, Any]:
    """Estimate funding/OI/liquidations from spot data.

    Stateless and bounded: the same spot snapshot always yields the same figures, and
    open interest stays a small fraction of market cap.
    """
    change = float(row.change_24h or 0.0)
    market_cap = max(0.0, float(row.market_cap or 0.0))
    volume = max(0.0, float(row.volume_24h or 0.0))
    funding_rate_8h = _clamp(change / 2400.0, -0.003, 0.003)
    open_interest = market_cap * _EST_OI_TO_MARKET_CAP if market_cap > 0 else volume * _EST_OI_TO_VOLUME
    liq_ratio = min(_EST_LIQ_MAX_RATIO, _EST_LIQ_BASE_RATIO + abs(change) * _EST_LIQ_PER_PCT_MOVE)
    total_liq = open_interest * liq_ratio
    # A rally squeezes shorts; a sell-off flushes longs.
    long_share = 0.35 if change >= 0 else 0.65
    long_liq = total_liq * long_share
    short_liq = total_liq - long_liq
    return {
        "symbol": row.symbol,
        "funding_rate_8h": funding_rate_8h,
        "open_interest_usd": open_interest,
        "long_liquidations_24h": long_liq,
        "short_liquidations_24h": short_liq,
        "liquidations_24h": long_liq + short_liq,
        "updated_at": updated_at,
    }


@router.get("/v1/crypto/derivatives", response_model=CryptoDerivativesResponse)
async def crypto_derivatives(limit: int = Query(default=40, ge=1, le=200)) -> CryptoDerivativesResponse:
    from backend.realtime.binance_ws import get_binance_derivatives_state

    stream_state = get_binance_derivatives_state()
    if stream_state.has_data():
        # Exchange-reported funding, open interest and liquidations from Binance futures.
        snapshot = stream_state.snapshot(limit=limit)
        items = [
            {
                "symbol": item["symbol"],
                "funding_rate_8h": item["funding_rate_8h"],
                "open_interest_usd": item["open_interest_usd"],
                "long_liquidations_24h": item["long_liquidations_24h"],
                "short_liquidations_24h": item["short_liquidations_24h"],
                "liquidations_24h": item["liquidations_24h"],
                "updated_at": item["updated_at"],
            }
            for item in snapshot["items"]
        ]
        return {
            "items": items,
            "totals": snapshot["totals"],
            "source": "binance",
            "liquidations_since": snapshot["liquidations_since"],
            "ts": _now_iso(),
        }

    rows = await _load_rows(limit=max(60, limit))
    rows.sort(key=lambda x: abs(x.change_24h), reverse=True)
    updated_at = _now_iso()
    items = [_estimate_derivatives_row(row, updated_at) for row in rows[:limit]]
    items.sort(key=lambda item: item["liquidations_24h"], reverse=True)
    totals = {
        key: sum(float(item[key]) for item in items)
        for key in ("open_interest_usd", "long_liquidations_24h", "short_liquidations_24h", "liquidations_24h")
    }
    return {"items": items, "totals": totals, "source": "estimated", "ts": _now_iso()}


@router.get("/v1/crypto/defi", response_model=CryptoDefiResponse)
async def crypto_defi_dashboard() -> CryptoDefiResponse:
    rows = await _load_rows(limit=200)
    defi_rows = [r for r in rows if r.sector == "DeFi"]
    if not defi_rows:
        return {
            "headline": {
                "tvl_usd": 0.0,
                "dex_volume_24h": 0.0,
                "lending_borrowed_usd": 0.0,
                "defi_change_24h": 0.0,
            },
            "protocols": [],
            "ts": _now_iso(),
        }

    total_cap = sum(r.market_cap for r in defi_rows) or 1.0
    tvl = sum(r.market_cap * 0.18 for r in defi_rows)
    dex_volume = sum(r.volume_24h * 0.65 for r in defi_rows)
    borrowed = sum(r.market_cap * 0.07 for r in defi_rows)
    change = sum((r.market_cap / total_cap) * r.change_24h for r in defi_rows)
    protocols = [
        {
            "symbol": r.symbol,
            "name": r.name,
            "price": r.price,
            "change_24h": r.change_24h,
            "market_cap": r.market_cap,
            "dominance_pct": (r.market_cap / total_cap) * 100.0,
            "tvl_proxy_usd": r.market_cap * 0.18,
        }
        for r in sorted(defi_rows, key=lambda x: x.market_cap, reverse=True)
    ]
    return {
        "headline": {
            "tvl_usd": tvl,
            "dex_volume_24h": dex_volume,
            "lending_borrowed_usd": borrowed,
            "defi_change_24h": change,
        },
        "protocols": protocols,
        "ts": _now_iso(),
    }


@router.get("/v1/crypto/correlation", response_model=CryptoCorrelationResponse)
async def crypto_correlation_matrix(
    window: int = Query(default=30, ge=5, le=180),
    limit: int = Query(default=8, ge=2, le=20),
) -> CryptoCorrelationResponse:
    rows = await _load_rows(limit=120)
    rows.sort(key=lambda x: x.market_cap, reverse=True)
    returns_by_symbol: dict[str, list[float]] = {}

    # Walk down the market-cap list until `limit` coins have real history. A coin whose
    # chart is missing (e.g. Yahoo delisted the symbol) is skipped rather than failing the
    # whole matrix or being filled with synthetic returns that would read as real correlation.
    for row in rows:
        if len(returns_by_symbol) >= limit:
            break
        try:
            returns = await _returns_from_charts(row.symbol, window)
        except Exception:
            continue
        if len(returns) >= 2:
            returns_by_symbol[row.symbol] = returns[-window:]
    symbols = list(returns_by_symbol)

    matrix: list[list[float]] = []
    for left in symbols:
        row_vals: list[float] = []
        for right in symbols:
            if left == right:
                row_vals.append(1.0)
            else:
                row_vals.append(_corr(returns_by_symbol[left], returns_by_symbol[right]))
        matrix.append(row_vals)

    return {
        "symbols": symbols,
        "window": window,
        "matrix": matrix,
        "ts": _now_iso(),
    }


@router.get("/v1/crypto/coins/{symbol}", response_model=CryptoCoinDetailResponse)
async def crypto_coin_detail(symbol: str) -> CryptoCoinDetailResponse:
    detail = await market_service.coin_detail(symbol)
    if detail is None:
        raise HTTPException(status_code=404, detail="Crypto asset not found")
    return detail
