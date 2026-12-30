from __future__ import annotations

from datetime import datetime, date, timezone
import json
from typing import Annotated, Any, Literal
from uuid import uuid4
from pydantic import AfterValidator, BaseModel, Field, ConfigDict, field_serializer, field_validator, model_serializer, model_validator
from backend.underwriting.routes import Assumptions


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: str = Field(default_factory=lambda: str(uuid4()), min_length=1, max_length=120)
    claim: str = Field(min_length=1, max_length=10000)
    stance: Literal["supporting", "opposing", "neutral"] = "neutral"
    source_url: str | None = Field(default=None, max_length=2000)
    source_title: str = Field(default="", max_length=500)
    quote: str = Field(default="", max_length=20000)
    published_at: datetime | None = None
    observed_at: datetime | None = None
    metric: str | None = Field(default=None, max_length=120)
    value: float | None = None
    unit: str | None = Field(default=None, max_length=40)
    period: str | None = Field(default=None, max_length=80)
    document_id: int | None = None
    page: int | None = Field(default=None, ge=1)
    origin: Literal["sourced", "computed"] = "sourced"
    formula: str | None = Field(default=None, max_length=2000)

    @model_serializer(mode="wrap")
    def omit_default_origin(self, handler):
        # Sourced evidence keeps its original stored shape, so records saved before
        # these fields existed do not look changed the next time they are compared.
        data = handler(self)
        if data.get("origin") == "sourced":
            del data["origin"]
        if data.get("formula") is None:
            data.pop("formula", None)
        return data

    @field_validator("source_url")
    @classmethod
    def safe_url(cls, value):
        if value and not value.startswith(("https://", "http://")):
            raise ValueError("Source URL must use http or https")
        return value


def _sourced_only(values: list[Evidence] | None) -> list[Evidence] | None:
    if any(e.origin != "sourced" or e.formula is not None or e.id.startswith("computed:") for e in values or []):
        raise ValueError("Computed evidence is created by the server and cannot be submitted")
    return values


# Every payload a caller can send uses this; only server code builds computed evidence.
SourcedEvidence = Annotated[list[Evidence], AfterValidator(_sourced_only)]


class ThesisCondition(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: str = Field(default_factory=lambda: str(uuid4()), min_length=1, max_length=120)
    label: str = Field(min_length=1, max_length=240)
    metric: str = Field(min_length=1, max_length=120)
    operator: Literal["gte", "lte", "gt", "lt", "eq"] = "gte"
    threshold: float
    unit: str = Field(min_length=1, max_length=40)
    period: str | None = Field(default=None, max_length=80)
    enabled: bool = True


class EarningsMetric(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    metric: str = Field(min_length=1, max_length=120)
    label: str = Field(min_length=1, max_length=240)
    unit: str = Field(min_length=1, max_length=40)
    expected: float | None = None
    guidance_low: float | None = None
    guidance_high: float | None = None
    actual: float | None = None
    source_url: str | None = None
    quote: str = Field(default="", max_length=20000)
    published_at: datetime | None = None
    guidance_source_url: str | None = None
    guidance_quote: str = Field(default="", max_length=20000)

    @field_validator("source_url", "guidance_source_url")
    @classmethod
    def safe_url(cls, value):
        return Evidence.safe_url(value)

    @model_validator(mode="after")
    def ordered_guidance(self):
        if self.guidance_low is not None and self.guidance_high is not None and self.guidance_low > self.guidance_high:
            raise ValueError("Guidance lower bound must not exceed upper bound")
        if self.actual is not None and not (self.source_url and self.quote.strip() and self.published_at):
            raise ValueError("Reported actuals need a source URL, quotation and publication date")
        if self.actual is not None and self.published_at:
            published = self.published_at.replace(tzinfo=timezone.utc) if self.published_at.tzinfo is None else self.published_at
            if published > datetime.now(timezone.utc):
                raise ValueError("A reported actual cannot have a future publication date")
        return self


class EarningsReview(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: str = Field(default_factory=lambda: str(uuid4()), min_length=1, max_length=120)
    period: str = Field(min_length=1, max_length=80)
    expected_report_date: date | None = None
    recorded_at: datetime | None = None
    reviewed_at: datetime | None = None
    metrics: list[EarningsMetric] = Field(min_length=1, max_length=30)
    notes: str = Field(default="", max_length=20000)

    @field_validator("metrics")
    @classmethod
    def unique_metrics(cls, values):
        if len({m.metric for m in values}) != len(values):
            raise ValueError("Review metric names must be unique")
        return values


class EarningsReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(ge=1)
    review: EarningsReview


MAX_VALUATION_CHARS = 100_000


class ValuationCase(BaseModel):
    """What the user believed, and what it was worth, on the day the case was saved."""
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    saved_at: datetime
    price: float | None = Field(default=None, gt=0)
    price_currency: str | None = Field(default=None, max_length=16)
    statement_currency: str | None = Field(default=None, max_length=16)
    fiscal_end: date | None = None
    variant_view: str = Field(default="", max_length=50000)  # same cap as thesis
    assumptions: Assumptions
    valuation: dict[str, Any]

    @field_validator("valuation")
    @classmethod
    def bounded_json(cls, value):
        try:
            size = len(json.dumps(value, allow_nan=False))
        except (TypeError, ValueError, RecursionError):
            raise ValueError("Valuation must be plain JSON with finite numbers") from None
        if size > MAX_VALUATION_CHARS:
            raise ValueError("Valuation is too large")
        return value

    @field_serializer("assumptions")
    def contract_shape(self, value):
        return value.model_dump(mode="json", exclude_none=True)


class DossierCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    title: str = Field(min_length=1, max_length=240)
    symbol: str = Field(min_length=1, max_length=64)
    market: str = Field(default="", max_length=24)
    thesis: str = Field(default="", max_length=50000)
    assumptions: list[str] = Field(default_factory=list, max_length=100)
    thesis_conditions: list[ThesisCondition] = Field(default_factory=list, max_length=100)
    earnings_reviews: list[EarningsReview] = Field(default_factory=list, max_length=100)
    catalysts: list[str] = Field(default_factory=list, max_length=100)
    invalidation_conditions: list[str] = Field(default_factory=list, max_length=100)
    evidence: SourcedEvidence = Field(default_factory=list, max_length=500)
    valuation_case: ValuationCase | None = None
    linked_run_ids: list[str] = Field(default_factory=list, max_length=100)
    portfolio_id: str | None = Field(default=None, max_length=64)
    monitoring_enabled: bool = False
    source_fetch_enabled: bool = False
    materiality_threshold: float = Field(default=5.0, ge=0, le=1000)

    @field_validator("title", "symbol")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Must not be blank")
        return value.strip()

    @field_validator("evidence", "thesis_conditions", "earnings_reviews")
    @classmethod
    def unique_ids(cls, values):
        if len({e.id for e in values}) != len(values):
            raise ValueError("IDs must be unique")
        return values


class DossierUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    expected_revision: int | None = Field(default=None, ge=1)
    title: str | None = None
    symbol: str | None = None
    market: str | None = None
    thesis: str | None = None
    assumptions: list[str] | None = None
    thesis_conditions: list[ThesisCondition] | None = None
    catalysts: list[str] | None = None
    invalidation_conditions: list[str] | None = None
    evidence: SourcedEvidence | None = None
    valuation_case: ValuationCase | None = None
    linked_run_ids: list[str] | None = None
    portfolio_id: str | None = None
    monitoring_enabled: bool | None = None
    source_fetch_enabled: bool | None = None
    materiality_threshold: float | None = None


class MonitorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    evidence: SourcedEvidence | None = Field(default=None, max_length=500)

    @field_validator("evidence")
    @classmethod
    def unique_evidence_ids(cls, values):
        if values is not None and len({e.id for e in values}) != len(values):
            raise ValueError("Evidence IDs must be unique")
        return values
