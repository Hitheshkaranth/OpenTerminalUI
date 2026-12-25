from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, List, Optional
from uuid import uuid4
import re

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel, Field, ConfigDict, field_validator
from sqlalchemy.orm import Session

from backend.api.deps import get_db
from backend.auth.deps import get_current_user
from backend.db.models import WatchlistORM

router = APIRouter(prefix="/api/watchlists", tags=["watchlists"])

MAX_WATCHLIST_SYMBOLS = 1000
MAX_BULK_SYMBOLS = 500


def _clean_name(value: str) -> str:
    name = value.strip()
    if not name or any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise ValueError("Enter a watchlist name without control characters.")
    return name


def _clean_symbols(symbols: List[str], limit: int) -> List[str]:
    # Import UI limits are not an API security boundary. Validate the complete
    # write before touching persistent membership, including direct API calls.
    if len(symbols) > limit:
        raise HTTPException(status_code=422, detail=f"At most {limit} symbols are allowed per request.")
    normalized = []
    for value in symbols:
        symbol = value.strip().upper()
        if not re.fullmatch(r"[A-Z0-9^][A-Z0-9._:=&^/\-]{0,79}", symbol):
            raise HTTPException(status_code=422, detail="Symbols must contain 1–80 financial identifier characters without whitespace or formula syntax.")
        normalized.append(symbol)
    return list(dict.fromkeys(normalized))


class WatchlistBase(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    column_config: dict = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _clean_name(value)


class WatchlistCreate(WatchlistBase):
    symbols: List[str] = Field(default_factory=list, max_length=MAX_WATCHLIST_SYMBOLS)


class WatchlistUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    symbols: Optional[List[str]] = Field(default=None, max_length=MAX_WATCHLIST_SYMBOLS)
    column_config: Optional[dict] = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        return _clean_name(value) if value is not None else None


class WatchlistResponse(BaseModel):
    # Read existing records without imposing new write limits retroactively.
    name: str
    column_config: dict = Field(default_factory=dict)
    id: str
    symbols: List[str]
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


@router.get("", response_model=List[WatchlistResponse])
def list_watchlists(db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    user_id = current_user.id
    items = db.query(WatchlistORM).filter(WatchlistORM.user_id == user_id).all()

    # If no watchlists exist, create a default one
    if not items:
        default_wl = WatchlistORM(
            id=str(uuid4()),
            user_id=user_id,
            name="Default Watchlist",
            symbols_json=["AAPL", "MSFT", "TSLA", "GOOGL"],
            column_config_json={},
            created_at=datetime.now(timezone.utc)
        )
        db.add(default_wl)
        db.commit()
        db.refresh(default_wl)
        items = [default_wl]

    results = []
    for item in items:
        results.append({
            "id": item.id,
            "name": item.name,
            "symbols": item.symbols_json,
            "column_config": item.column_config_json,
            "created_at": item.created_at
        })
    return results


DUPLICATE_WATCHLIST_DETAIL = "A watchlist with this name already exists."


def _name_taken(db: Session, user_id: Any, name: str, exclude_id: str | None = None) -> bool:
    wanted = name.strip().casefold()
    rows = db.query(WatchlistORM.id, WatchlistORM.name).filter(WatchlistORM.user_id == user_id).all()
    return any(str(row.name or "").strip().casefold() == wanted and row.id != exclude_id for row in rows)


@router.post("", response_model=WatchlistResponse)
def create_watchlist(payload: WatchlistCreate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    user_id = current_user.id
    if _name_taken(db, user_id, payload.name):
        raise HTTPException(status_code=409, detail=DUPLICATE_WATCHLIST_DETAIL)
    new_wl = WatchlistORM(
        id=str(uuid4()),
        user_id=user_id,
        name=payload.name,
        # Creation historically ignores blank import rows. Keep that behavior
        # while validating every nonblank identifier before persisting anything.
        symbols_json=_clean_symbols([symbol for symbol in payload.symbols if symbol.strip()], MAX_WATCHLIST_SYMBOLS),
        column_config_json=payload.column_config,
        created_at=datetime.now(timezone.utc)
    )
    db.add(new_wl)
    db.commit()
    db.refresh(new_wl)
    return {
        "id": new_wl.id,
        "name": new_wl.name,
        "symbols": new_wl.symbols_json,
        "column_config": new_wl.column_config_json,
        "created_at": new_wl.created_at
    }


@router.put("/{watchlist_id}", response_model=WatchlistResponse)
def update_watchlist(watchlist_id: str, payload: WatchlistUpdate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    wl = db.query(WatchlistORM).filter(WatchlistORM.id == watchlist_id, WatchlistORM.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found")

    normalized_symbols = _clean_symbols(payload.symbols, MAX_WATCHLIST_SYMBOLS) if payload.symbols is not None else None
    if payload.name is not None and _name_taken(db, current_user.id, payload.name, exclude_id=wl.id):
        raise HTTPException(status_code=409, detail=DUPLICATE_WATCHLIST_DETAIL)
    if payload.name is not None:
        wl.name = payload.name
    if payload.symbols is not None:
        wl.symbols_json = normalized_symbols
    if payload.column_config is not None:
        wl.column_config_json = payload.column_config

    db.commit()
    db.refresh(wl)
    return {
        "id": wl.id,
        "name": wl.name,
        "symbols": wl.symbols_json,
        "column_config": wl.column_config_json,
        "created_at": wl.created_at
    }


@router.delete("/{watchlist_id}")
def delete_watchlist(watchlist_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    wl = db.query(WatchlistORM).filter(WatchlistORM.id == watchlist_id, WatchlistORM.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found")
    db.delete(wl)
    db.commit()
    return {"status": "deleted"}


@router.post("/{watchlist_id}/symbols", response_model=WatchlistResponse)
def add_symbols(watchlist_id: str, symbols: List[str] = Body(..., max_length=MAX_BULK_SYMBOLS), db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    wl = db.query(WatchlistORM).filter(WatchlistORM.id == watchlist_id, WatchlistORM.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found")

    current_symbols = list(wl.symbols_json)
    for s_upper in _clean_symbols(symbols, MAX_BULK_SYMBOLS):
        if s_upper not in current_symbols:
            current_symbols.append(s_upper)

    if len(current_symbols) > MAX_WATCHLIST_SYMBOLS:
        raise HTTPException(status_code=422, detail=f"A watchlist can contain at most {MAX_WATCHLIST_SYMBOLS} symbols.")

    wl.symbols_json = current_symbols
    db.commit()
    db.refresh(wl)
    return {
        "id": wl.id,
        "name": wl.name,
        "symbols": wl.symbols_json,
        "column_config": wl.column_config_json,
        "created_at": wl.created_at
    }


@router.delete("/{watchlist_id}/symbols/{symbol}", response_model=WatchlistResponse)
def remove_symbol(watchlist_id: str, symbol: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    wl = db.query(WatchlistORM).filter(WatchlistORM.id == watchlist_id, WatchlistORM.user_id == current_user.id).first()
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found")

    s_upper = symbol.strip().upper()
    current_symbols = [s for s in wl.symbols_json if s != s_upper]

    wl.symbols_json = current_symbols
    db.commit()
    db.refresh(wl)
    return {
        "id": wl.id,
        "name": wl.name,
        "symbols": wl.symbols_json,
        "column_config": wl.column_config_json,
        "created_at": wl.created_at
    }
