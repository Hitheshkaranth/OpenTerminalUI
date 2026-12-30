from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend.underwriting import service

router = APIRouter(prefix="/api/underwriting", tags=["underwriting"])


class Case(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    growth: float
    margin: float | None = None
    ronic: float | None = None
    roe: float | None = None
    fade_years: int = Field(ge=0, le=30)
    weight: float = Field(ge=0, le=1)


class Cases(BaseModel):
    model_config = ConfigDict(extra="forbid")
    bear: Case
    base: Case
    bull: Case


class Assumptions(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    model: Literal["fcff", "residual_income"]
    discount_rate: float
    terminal_growth: float
    cases: Cases


@router.get("/{symbol}")
async def overview(symbol: str) -> dict:
    """Business quality, cash quality, balance sheet, capital use and default valuation cases."""
    return await service.build_overview(symbol)


@router.post("/{symbol}/value")
async def value(symbol: str, assumptions: Assumptions) -> dict:
    """Recompute the valuation from edited cases."""
    try:
        return await service.value_with(symbol, assumptions.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
