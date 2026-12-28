from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.api.deps import fetch_stock_snapshot_coalesced, get_db
from backend.auth.deps import get_current_user
from backend.models import (
    PortfolioHoldingORM,
    PortfolioORM,
    PortfolioTransactionORM,
    User,
)
from backend.services.portfolio_analytics import portfolio_analytics_service

router = APIRouter()


class PortfolioCreateRequest(BaseModel):
    name: str
    description: str = ""
    benchmark_symbol: str | None = None
    currency: str = "USD"
    starting_cash: float = Field(default=0.0, ge=0)


class PortfolioUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    benchmark_symbol: str | None = None
    currency: str | None = None


class PortfolioHoldingCreateRequest(BaseModel):
    symbol: str
    shares: float = Field(gt=0)
    cost_basis_per_share: float = Field(gt=0)
    purchase_date: str = ""
    notes: str = ""
    lot_id: str = ""


class PortfolioTransactionCreateRequest(BaseModel):
    symbol: str
    type: str = Field(pattern="^(buy|sell|dividend)$")
    shares: float = Field(default=0.0, ge=0)
    price: float = Field(default=0.0, ge=0)
    date: str
    fees: float = Field(default=0.0, ge=0)
    lot_id: str = ""
    notes: str = ""


def _portfolio_for_user(db: Session, portfolio_id: str, user_id: str) -> PortfolioORM:
    row = db.query(PortfolioORM).filter(PortfolioORM.id == portfolio_id, PortfolioORM.user_id == user_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Portfolio not found")
    return row


async def _quote_map(symbols: list[str]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for sym in symbols:
        out[sym] = await fetch_stock_snapshot_coalesced(sym)
    return out


def _parse_day(value: str) -> date | None:
    """Calendar day of a user-entered date, with or without a time and UTC offset."""
    try:
        return datetime.fromisoformat(value).date()
    except (TypeError, ValueError):
        return None


def _parse_time(value: str) -> datetime | None:
    """Moment of a user-entered date. Without a UTC offset it is read as UTC, without a time as midnight."""
    try:
        moment = datetime.fromisoformat(value)
        return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment
    except (TypeError, ValueError):
        return None


@router.post("/portfolios")
def create_portfolio(
    payload: PortfolioCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = PortfolioORM(
        user_id=current_user.id,
        name=payload.name.strip() or "Portfolio",
        description=payload.description.strip(),
        benchmark_symbol=(payload.benchmark_symbol or "").strip().upper() or None,
        currency=(payload.currency or "USD").strip().upper(),
        starting_cash=float(payload.starting_cash),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "name": row.name}


@router.get("/portfolios")
async def list_portfolios(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    rows = (
        db.query(PortfolioORM)
        .filter(PortfolioORM.user_id == current_user.id)
        .order_by(PortfolioORM.created_at.desc())
        .all()
    )
    out = []
    for row in rows:
        holdings = db.query(PortfolioHoldingORM).filter(PortfolioHoldingORM.portfolio_id == row.id).all()
        symbols = sorted({h.symbol for h in holdings if h.symbol})
        quotes = await _quote_map(symbols) if symbols else {}
        total_value = 0.0
        for h in holdings:
            px = float((quotes.get(h.symbol, {}) or {}).get("current_price") or 0.0)
            total_value += float(h.shares) * px
        out.append(
            {
                "id": row.id,
                "name": row.name,
                "description": row.description,
                "benchmark_symbol": row.benchmark_symbol,
                "currency": row.currency,
                "created_at": row.created_at.isoformat(),
                "total_value": total_value,
            }
        )
    return {"items": out}


@router.get("/portfolios/{portfolio_id}")
def get_portfolio(
    portfolio_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = _portfolio_for_user(db, portfolio_id, current_user.id)
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "benchmark_symbol": row.benchmark_symbol,
        "currency": row.currency,
        "starting_cash": row.starting_cash,
        "created_at": row.created_at.isoformat(),
    }


@router.patch("/portfolios/{portfolio_id}")
def update_portfolio(
    portfolio_id: str,
    payload: PortfolioUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = _portfolio_for_user(db, portfolio_id, current_user.id)
    if payload.name is not None:
        row.name = payload.name.strip() or row.name
    if payload.description is not None:
        row.description = payload.description
    if payload.benchmark_symbol is not None:
        row.benchmark_symbol = payload.benchmark_symbol.strip().upper() or None
    if payload.currency is not None:
        row.currency = payload.currency.strip().upper() or row.currency
    db.commit()
    return {"status": "updated", "id": row.id}


@router.delete("/portfolios/{portfolio_id}")
def delete_portfolio(
    portfolio_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = _portfolio_for_user(db, portfolio_id, current_user.id)
    db.delete(row)
    db.commit()
    return {"status": "deleted", "id": portfolio_id}


@router.post("/portfolios/{portfolio_id}/holdings")
def add_portfolio_holding(
    portfolio_id: str,
    payload: PortfolioHoldingCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _portfolio_for_user(db, portfolio_id, current_user.id)
    symbol = payload.symbol.strip().upper()
    lot_id = payload.lot_id.strip() or datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    row = PortfolioHoldingORM(
        portfolio_id=portfolio_id,
        symbol=symbol,
        shares=float(payload.shares),
        cost_basis_per_share=float(payload.cost_basis_per_share),
        purchase_date=payload.purchase_date,
        notes=payload.notes,
        lot_id=lot_id,
    )
    db.add(row)
    db.add(
        PortfolioTransactionORM(
            portfolio_id=portfolio_id,
            symbol=symbol,
            type="buy",
            shares=float(payload.shares),
            price=float(payload.cost_basis_per_share),
            date=payload.purchase_date or datetime.now(timezone.utc).date().isoformat(),
            fees=0.0,
            lot_id=lot_id,
            notes=payload.notes,
        )
    )
    db.commit()
    db.refresh(row)
    return {"id": row.id, "symbol": row.symbol}


@router.get("/portfolios/{portfolio_id}/holdings")
async def list_portfolio_holdings(
    portfolio_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _portfolio_for_user(db, portfolio_id, current_user.id)
    rows = (
        db.query(PortfolioHoldingORM)
        .filter(PortfolioHoldingORM.portfolio_id == portfolio_id)
        .order_by(PortfolioHoldingORM.created_at.desc())
        .all()
    )
    symbols = sorted({r.symbol for r in rows if r.symbol})
    quotes = await _quote_map(symbols) if symbols else {}
    return {
        "items": [
            {
                "id": r.id,
                "symbol": r.symbol,
                "shares": r.shares,
                "cost_basis_per_share": r.cost_basis_per_share,
                "purchase_date": r.purchase_date,
                "notes": r.notes,
                "lot_id": r.lot_id,
                "current_price": float((quotes.get(r.symbol, {}) or {}).get("current_price") or 0.0),
            }
            for r in rows
        ]
    }


@router.post("/portfolios/{portfolio_id}/transactions")
def add_portfolio_transaction(
    portfolio_id: str,
    payload: PortfolioTransactionCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _portfolio_for_user(db, portfolio_id, current_user.id)
    symbol = payload.symbol.strip().upper()
    tx = PortfolioTransactionORM(
        portfolio_id=portfolio_id,
        symbol=symbol,
        type=payload.type,
        shares=float(payload.shares),
        price=float(payload.price),
        date=payload.date,
        fees=float(payload.fees),
        lot_id=payload.lot_id.strip(),
        notes=payload.notes,
    )
    db.add(tx)

    if payload.type in {"buy", "sell"} and payload.shares > 0:
        lot_id = payload.lot_id.strip() or ("manual" if payload.type == "sell" else datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S"))
        row = (
            db.query(PortfolioHoldingORM)
            .filter(
                PortfolioHoldingORM.portfolio_id == portfolio_id,
                PortfolioHoldingORM.symbol == symbol,
                PortfolioHoldingORM.lot_id == lot_id,
            )
            .first()
        )
        if row is None and payload.type == "buy":
            row = PortfolioHoldingORM(
                portfolio_id=portfolio_id,
                symbol=symbol,
                shares=float(payload.shares),
                cost_basis_per_share=float(payload.price),
                purchase_date=payload.date,
                notes=payload.notes,
                lot_id=lot_id,
            )
            db.add(row)
        elif row is not None:
            if payload.type == "buy":
                old_shares = float(row.shares)
                add_shares = float(payload.shares)
                new_shares = old_shares + add_shares
                row.cost_basis_per_share = (
                    (old_shares * float(row.cost_basis_per_share) + add_shares * float(payload.price)) / max(new_shares, 1e-9)
                )
                row.shares = new_shares
            else:
                row.shares = max(0.0, float(row.shares) - float(payload.shares))
        if row is not None and row.shares <= 0:
            db.delete(row)

    db.commit()
    db.refresh(tx)
    return {"id": tx.id, "status": "created"}


@router.get("/portfolios/{portfolio_id}/transactions")
def list_portfolio_transactions(
    portfolio_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _portfolio_for_user(db, portfolio_id, current_user.id)
    rows = (
        db.query(PortfolioTransactionORM)
        .filter(PortfolioTransactionORM.portfolio_id == portfolio_id)
        .order_by(PortfolioTransactionORM.created_at.desc())
        .all()
    )
    return {
        "items": [
            {
                "id": r.id,
                "symbol": r.symbol,
                "type": r.type,
                "shares": r.shares,
                "price": r.price,
                "date": r.date,
                "fees": r.fees,
                "lot_id": r.lot_id,
                "notes": r.notes,
            }
            for r in rows
        ]
    }


@router.get("/portfolios/{portfolio_id}/analytics")
async def get_portfolio_analytics(
    portfolio_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    portfolio = _portfolio_for_user(db, portfolio_id, current_user.id)
    holdings = db.query(PortfolioHoldingORM).filter(PortfolioHoldingORM.portfolio_id == portfolio_id).all()
    transactions = db.query(PortfolioTransactionORM).filter(PortfolioTransactionORM.portfolio_id == portfolio_id).all()

    symbols = sorted({h.symbol for h in holdings if h.symbol})
    quotes = await _quote_map(symbols) if symbols else {}

    total_cost = 0.0
    total_value = 0.0
    # P&L only compares holdings that have a live price, as in GET /portfolio.
    priced_cost = 0.0
    day_change = 0.0
    sectors: dict[str, float] = {}
    markets: dict[str, float] = {}
    top_rows: list[dict[str, Any]] = []
    holding_views: list[SimpleNamespace] = []
    for h in holdings:
        cost = float(h.shares) * float(h.cost_basis_per_share)
        total_cost += cost
        holding_views.append(
            SimpleNamespace(
                ticker=h.symbol,
                quantity=float(h.shares),
                avg_buy_price=float(h.cost_basis_per_share),
            )
        )
        snap = quotes.get(h.symbol, {}) or {}
        px = float(snap.get("current_price") or 0.0)
        if not px > 0:
            continue
        mv = float(h.shares) * px
        pnl = mv - cost
        total_value += mv
        priced_cost += cost
        sector = str(snap.get("sector") or "Unknown")
        sectors[sector] = sectors.get(sector, 0.0) + mv
        ex = str(snap.get("exchange") or "Unknown")
        mk = "NSE" if ex in {"NSE", "BSE"} else "US"
        markets[mk] = markets.get(mk, 0.0) + mv
        chg = float(snap.get("change_pct") or 0.0)
        if chg > -100:
            # The quoted change is relative to the previous close, not to today's price.
            day_change += mv - mv / (1 + chg / 100.0)
        top_rows.append({"symbol": h.symbol, "pnl_pct": (pnl / cost * 100.0) if cost > 0 else 0.0, "day_change_pct": chg})

    unrealized = total_value - priced_cost
    top_gainers = sorted(top_rows, key=lambda x: x["pnl_pct"], reverse=True)[:5]
    top_losers = sorted(top_rows, key=lambda x: x["pnl_pct"])[:5]
    previous_value = total_value - day_change
    day_change_pct = (day_change / previous_value) * 100.0 if previous_value > 0 else 0.0

    today = datetime.now(timezone.utc).date()
    starting_cash = float(portfolio.starting_cash or 0.0)
    cash = lowest_cash = starting_cash
    realized = 0.0
    bought = 0.0
    buy_fees = 0.0
    dividend_income_ytd = 0.0
    # A date that can't be read counts as the time of entry, which the database returns as UTC without an offset.
    for tx in sorted(transactions, key=lambda t: (_parse_time(t.date) or t.created_at.replace(tzinfo=timezone.utc), t.created_at)):
        amount = float(tx.shares) * float(tx.price)
        fees = float(tx.fees or 0.0)
        if tx.type == "buy":
            bought += amount
            buy_fees += fees
            cash -= amount + fees
        else:
            income = (amount if tx.type == "sell" else float(tx.price)) - fees
            realized += income
            cash += income
            day = _parse_day(tx.date)
            if tx.type == "dividend" and day and day.year == today.year and day <= today:
                dividend_income_ytd += float(tx.price)
        lowest_cash = min(lowest_cash, cash)
    if any(tx.type == "sell" for tx in transactions):
        # Bought but no longer held: that cost belongs to the shares sold.
        realized -= max(0.0, bought - total_cost)

    # created_at comes back from the database without a time zone, so compare calendar days.
    days = [portfolio.created_at.date(), *(_parse_day(h.purchase_date) for h in holdings), *(_parse_day(tx.date) for tx in transactions)]
    years = (today - min(day for day in days if day)).days / 365.25
    # Purchases beyond the available cash count as money added.
    invested = starting_cash - min(0.0, lowest_cash)
    gain = unrealized + realized - buy_fees
    growth = max(0.0, 1.0 + gain / invested) if invested > 0 else 1.0
    if years > 1:
        # Shorter periods keep the plain return: a first day of +1% is not +3,700% a year.
        growth **= 1 / years
    annualized_return = (growth - 1.0) * 100.0

    sharpe_ratio = 0.0
    max_drawdown = 0.0
    if holding_views:
        try:
            risk = await portfolio_analytics_service.risk_metrics(holding_views, risk_free_rate=0.06, benchmark=portfolio.benchmark_symbol or "NIFTY50")
            sharpe_ratio = float(risk.get("sharpe_ratio") or 0.0)
            max_drawdown = float(risk.get("max_drawdown") or 0.0) * 100.0
        except Exception:
            sharpe_ratio = 0.0
            max_drawdown = 0.0

    return {
        "portfolio_id": portfolio_id,
        "total_value": total_value,
        "total_cost": total_cost,
        "unrealized_pnl": unrealized,
        "unrealized_pnl_pct": (unrealized / priced_cost * 100.0) if priced_cost > 0 else 0.0,
        "realized_pnl": realized,
        "day_change": day_change,
        "day_change_pct": day_change_pct,
        "allocation_by_sector": [{"name": k, "value": v} for k, v in sorted(sectors.items(), key=lambda x: x[1], reverse=True)],
        "allocation_by_market": [{"name": k, "value": v} for k, v in sorted(markets.items(), key=lambda x: x[1], reverse=True)],
        "top_gainers": top_gainers,
        "top_losers": top_losers,
        "dividend_income_ytd": dividend_income_ytd,
        "annualized_return": annualized_return,
        "sharpe_ratio": sharpe_ratio,
        "max_drawdown": max_drawdown,
    }
