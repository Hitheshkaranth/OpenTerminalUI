from __future__ import annotations

from typing import Any

import numpy as np
from pydantic import BaseModel, Field, field_validator

from backend.shared.company_identity import company_url


class APIWarning(BaseModel):
    code: str
    message: str


class APIResponseMeta(BaseModel):
    warnings: list[APIWarning] = Field(default_factory=list)
    pagination: dict[str, Any] | None = None


class OhlcvPoint(BaseModel):
    t: int
    o: float
    h: float
    l: float
    c: float
    v: float


class ChartResponse(BaseModel):
    ticker: str
    interval: str
    currency: str = "INR"
    data: list[OhlcvPoint]
    meta: APIResponseMeta = Field(default_factory=APIResponseMeta)


class IndicatorPoint(BaseModel):
    t: int
    values: dict[str, float | None]


class IndicatorResponse(BaseModel):
    ticker: str
    indicator: str
    params: dict[str, Any]
    data: list[IndicatorPoint]
    meta: APIResponseMeta = Field(default_factory=APIResponseMeta)


class IndicatorRegistryItem(BaseModel):
    id: str
    name: str
    category: str
    supported_markets: list[str] = Field(default_factory=list)
    default_params: dict[str, Any] = Field(default_factory=dict)


class IndicatorRegistryResponse(BaseModel):
    items: list[IndicatorRegistryItem] = Field(default_factory=list)


class IndicatorComputeRequest(BaseModel):
    symbol: str
    indicator: str
    interval: str = "1d"
    range: str = "1y"
    market_type: str = "equity"
    params: dict[str, int | float] = Field(default_factory=dict)


class PythonExecuteRequest(BaseModel):
    code: str = Field(min_length=1, max_length=20000)
    timeout_seconds: float = Field(default=2.0, ge=0.1, le=10.0)


class PythonExecuteResponse(BaseModel):
    stdout: str = ""
    stderr: str = ""
    result: Any = None
    timed_out: bool = False


class StockSnapshot(BaseModel):
    ticker: str
    symbol: str
    company_name: str | None = None
    logo_url: str | None = None
    website: str | None = None
    sector: str | None = None
    industry: str | None = None
    current_price: float | None = None
    change_pct: float | None = None
    market_cap: float | None = None
    enterprise_value: float | None = None
    pe: float | None = None
    forward_pe_calc: float | None = None
    pb_calc: float | None = None
    ps_calc: float | None = None
    ev_ebitda: float | None = None
    roe_pct: float | None = None
    roa_pct: float | None = None
    op_margin_pct: float | None = None
    net_margin_pct: float | None = None
    rev_growth_pct: float | None = None
    eps_growth_pct: float | None = None
    div_yield_pct: float | None = None
    beta: float | None = None
    # Session + 52-week stats derived from daily history (latest bar = current session).
    previous_close: float | None = None
    open: float | None = None
    day_high: float | None = None
    day_low: float | None = None
    volume: float | None = None
    avg_volume: float | None = None
    high_52w: float | None = None
    low_52w: float | None = None
    currency: str | None = None
    country_code: str | None = None
    exchange: str | None = None
    classification: dict[str, Any] | None = None
    indices: list[str] = Field(default_factory=list)
    raw: dict[str, Any] = Field(default_factory=dict)
    provenance: dict[str, Any] | None = None

    @field_validator("logo_url", "website", mode="before")
    @classmethod
    def validate_company_link(cls, value: object) -> str | None:
        return company_url(value)


class PriceRange(BaseModel):
    low: float | None = None
    high: float | None = None


class EquityPerformanceSnapshot(BaseModel):
    symbol: str
    period_changes_pct: dict[str, float | None]
    max_up_move_pct: float | None = None
    max_down_move_pct: float | None = None
    day_range: PriceRange = Field(default_factory=PriceRange)
    range_52w: PriceRange = Field(default_factory=PriceRange)


class PromoterHoldingPoint(BaseModel):
    date: str
    promoter: float = 0.0
    fii: float = 0.0
    dii: float = 0.0
    public: float = 0.0


class PromoterHoldingsResponse(BaseModel):
    symbol: str
    history: list[PromoterHoldingPoint] = Field(default_factory=list)
    warning: str | None = None


class DeliveryPoint(BaseModel):
    date: str
    close: float
    volume: float
    delivery_pct: float


class DeliverySeriesResponse(BaseModel):
    symbol: str
    interval: str
    points: list[DeliveryPoint] = Field(default_factory=list)


class CapexPoint(BaseModel):
    date: str
    capex: float
    source: str


class CapexTrackerResponse(BaseModel):
    symbol: str
    points: list[CapexPoint] = Field(default_factory=list)


class TopBarTicker(BaseModel):
    key: str
    label: str
    symbol: str
    price: float | None = None
    change_pct: float | None = None


class TopBarTickersResponse(BaseModel):
    items: list[TopBarTicker] = Field(default_factory=list)


class ScreenerRuleRequest(BaseModel):
    field: str
    op: str
    value: float | str | int


class ScreenerRunRequest(BaseModel):
    rules: list[ScreenerRuleRequest]
    sort_by: str = "roe_pct"
    sort_order: str = "desc"
    limit: int = 50
    universe: str = "nse_eq"


class ScreenerRunResponse(BaseModel):
    count: int
    rows: list[dict[str, Any]]
    meta: APIResponseMeta = Field(default_factory=APIResponseMeta)


class DcfRequest(BaseModel):
    base_fcf: float
    growth_rate: float = 0.1
    discount_rate: float = 0.12
    terminal_growth: float = 0.04
    years: int = 5
    net_debt: float = 0.0
    shares_outstanding: float | None = None


class DcfResponse(BaseModel):
    enterprise_value: float | None = None
    equity_value: float | None = None
    per_share_value: float | None = None
    terminal_value: float | None = None
    projection: list[dict[str, float | int]] = Field(default_factory=list)
    currency: str | None = None
    unavailable_reason: str | None = None
    # base_fcf, growth_rate, discount_rate, terminal_growth, net_debt, years
    assumptions: dict[str, float | int] | None = None


class SearchResult(BaseModel):
    ticker: str
    name: str
    exchange: str | None = None
    country_code: str | None = None
    flag_emoji: str | None = None


class SearchResponse(BaseModel):
    query: str
    results: list[SearchResult]


class PeerMetric(BaseModel):
    metric: str
    target_value: float
    peer_median: float | None = None
    peer_mean: float | None = None
    target_percentile: float | None = None


class PeerResponse(BaseModel):
    ticker: str
    universe: str
    metrics: list[PeerMetric]
    # One row per peer (the Security Hub peers table); previously only medians were returned,
    # so that table always showed 0 rows.
    peers: list[dict[str, Any]] = Field(default_factory=list)


class ETFHolding(BaseModel):
    symbol: str
    name: str
    weight: float
    shares: float | None = None
    value: float | None = None


class ETFScreenerResponse(BaseModel):
    ticker: str
    name: str
    exchange: str
    category: str | None = None
    expense_ratio: float | None = None
    aum: float | None = None
    ytd_return: float | None = None
    three_year_return: float | None = None


class ETFHoldingsResponse(BaseModel):
    ticker: str
    holdings: list[ETFHolding]


class ETFOverlapResponse(BaseModel):
    tickers: list[str]
    overlap_pct: float
    common_holdings: list[ETFHolding]


class ETFFlowPoint(BaseModel):
    date: str
    net_flow: float


class ETFFlowResponse(BaseModel):
    ticker: str
    flows: list[ETFFlowPoint]


class ErrorPayload(BaseModel):
    error: str
    detail: str


def to_python_number(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        if isinstance(value, float) and (np.isnan(value) or np.isinf(value)):
            return None
        return float(value)
    return None
