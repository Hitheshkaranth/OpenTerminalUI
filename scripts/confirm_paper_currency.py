"""Offline confirmation of a single paper book's original units after migration 0018."""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import and_, or_, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.models import AgentProposal, AlertORM, AlertStatus, AuditLogORM, VirtualOrder, VirtualPortfolio, VirtualPosition, VirtualTrade
from backend.oms.service import log_audit
from backend.paper_trading.currency import quote_currency
from backend.shared.db import SessionLocal

EVENT = "paper.legacy_currency_confirmed"


@dataclass(frozen=True)
class Review:
    summary: dict
    # Retain exact rows for the second read, but never print or log order metadata.
    ledger: tuple


def check_history(book, positions, orders, trades) -> None:
    """Replay the legacy single-fill, long-only ledger without converting amounts."""
    filled = {o.id: o for o in orders if o.status == "filled"}
    cash = book.initial_capital
    holdings = {}
    for trade in sorted(trades, key=lambda t: t.timestamp):
        order = filled.pop(trade.order_id, None)
        if (order is None or order.symbol != trade.symbol or order.side != trade.side
                or order.quantity != trade.quantity or order.fill_price != trade.price):
            raise ValueError("Trade and fill history disagree. Reconcile the ledger first.")
        price, qty, fee = trade.price, trade.quantity, order.commission
        if not all(map(math.isfinite, (price, qty, fee))) or min(price, qty) <= 0 or fee < 0:
            raise ValueError("Invalid fill amounts.")
        held, basis = holdings.get(trade.symbol, (0.0, 0.0))
        if trade.side == "buy":
            cash -= price * qty + fee
            holdings[trade.symbol] = (held + qty, (held * basis + price * qty) / (held + qty))
        elif trade.side == "sell" and qty <= held:
            cash += max(0.0, price * qty - fee)
            holdings[trade.symbol] = (held - qty, basis if held > qty else 0.0)
            if trade.pnl_realized is not None and not math.isclose(
                trade.pnl_realized, (price - basis) * qty - fee, abs_tol=1e-7
            ):
                raise ValueError("Realized P&L does not match the ledger.")
        else:
            raise ValueError("Unsupported trade or missing purchase history.")
    if filled or not math.isclose(cash, book.current_cash, rel_tol=1e-12, abs_tol=1e-7):
        raise ValueError("Missing trades or unreconciled cash.")
    for pos in positions:
        qty, basis = holdings.pop(pos.symbol, (0.0, 0.0))
        if (pos.side != "long" or not math.isclose(qty, pos.quantity, abs_tol=1e-9)
                or not math.isclose(basis, pos.avg_entry_price, abs_tol=1e-7)):
            raise ValueError("Position or cost basis does not match trade history.")
    if any(qty for qty, _ in holdings.values()):
        raise ValueError("Missing positions for open trades.")


def check_order_alerts(db: Session, owner: str, portfolio: str, lock: bool) -> list[str]:
    """A currency change can introduce FX requirements after an alert consumes its trigger."""
    query = select(AlertORM.id, AlertORM.status, AlertORM.delivery_config).where(
        AlertORM.user_id == owner,
        AlertORM.status.in_([AlertStatus.ACTIVE.value, AlertStatus.PAUSED.value]),
    ).order_by(AlertORM.id)
    paused = []
    for alert_id, status, config in db.execute(query.with_for_update() if lock else query):
        actions = (config or {}).get("actions") or []
        if any(isinstance(a, dict) and a.get("type") == "paper_order"
               and a.get("portfolio_id") == portfolio for a in actions):
            if status == AlertStatus.ACTIVE.value:
                raise ValueError("Pause all paper-order alerts targeting this portfolio before correction.")
            paused.append(alert_id)
    return paused


def review(db: Session, owner: str, portfolio: str, target: str, *, lock: bool = False) -> Review:
    if target not in {"INR", "USD"}:
        raise ValueError("Choose INR or USD.")
    query = select(VirtualPortfolio).filter_by(id=portfolio, user_id=owner)
    book = db.scalar(query.with_for_update() if lock else query)
    if book is None:
        raise ValueError("Portfolio not found for this owner.")
    if db.scalar(select(AuditLogORM.id).filter_by(
        user_id=owner, event_type=EVENT, entity_type="virtual_portfolio", entity_id=portfolio
    ).limit(1)):
        raise ValueError("Currency already confirmed. No changes made.")
    if book.base_currency != "INR":
        raise ValueError("Only the legacy INR default can be reviewed.")
    if not all(math.isfinite(x) for x in (book.initial_capital, book.current_cash)):
        raise ValueError("Reconcile invalid balances first.")

    def rows(model):
        stmt = select(model.__table__).where(model.portfolio_id == portfolio).order_by(model.id)
        return tuple(db.execute(stmt.with_for_update() if lock else stmt).all())

    positions, orders, trades = rows(VirtualPosition), rows(VirtualOrder), rows(VirtualTrade)
    if any(o.status not in {"filled", "cancelled", "rejected"} for o in orders):
        raise ValueError("Resolve pending or in-progress orders first.")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    pending = select(AgentProposal.payload).where(
        AgentProposal.user_id == owner,
        AgentProposal.type.in_(["paper_order", "rebalance"]),
        or_(AgentProposal.status == "executing",
            and_(AgentProposal.status == "pending", AgentProposal.expires_at > now)),
    )
    for payload in db.scalars(pending):
        if not isinstance(payload, dict) or not payload.get("portfolio_id") or payload["portfolio_id"] == portfolio:
            raise ValueError("Resolve pending paper proposals first.")

    symbols = sorted({r.symbol for group in (positions, orders, trades) for r in group})
    paused_alert_ids = []
    if target != book.base_currency:
        paused_alert_ids = check_order_alerts(db, owner, portfolio, lock)
        # Newer fills can already be in base units. Never reinterpret their FX evidence.
        if any(o.signal_metadata for o in orders):
            raise ValueError("Orders contain metadata. Reconcile currency and FX history manually.")
        for symbol in symbols:
            clean = symbol.strip().upper()
            if not re.fullmatch(r"(?:[A-Z]+:)?[A-Z0-9]+(?:[.-][A-Z0-9]+)*", symbol) or clean.endswith((".NS", ".BO")):
                raise ValueError("Unrecognized or conflicting symbol. Review the ledger manually.")
            if ":" not in symbol:
                raise ValueError("Reconcile bare symbols to explicit exchange listings before correction.")
            if quote_currency(clean, {}, target) != target:
                raise ValueError("Conflicting or ambiguous listing. Reconcile cost basis manually.")
        check_history(book, positions, orders, trades)

    return Review({
        "owner_id": owner, "portfolio_id": portfolio, "name": book.name,
        "created_at": book.created_at.isoformat(), "current_currency": book.base_currency,
        "original_currency": target, "initial_capital": book.initial_capital,
        "current_cash": book.current_cash, "active": book.is_active, "positions": len(positions), "orders": len(orders),
        "trades": len(trades), "symbols": symbols, "paused_alert_ids": paused_alert_ids,
    }, (positions, orders, trades))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--owner-id", required=True)
    parser.add_argument("--portfolio-id", required=True)
    parser.add_argument("--currency", required=True, choices=("INR", "USD"))
    parser.add_argument("--apply", action="store_true", help="Prompt for confirmation after preview")
    args = parser.parse_args(argv)
    key = (args.owner_id, args.portfolio_id, args.currency)
    try:
        with SessionLocal() as db:
            preview = review(db, *key)
        print(json.dumps(preview.summary, indent=2, allow_nan=False))
        print("No FX conversion. Verify original units and listings against pre-upgrade records.")
        if not args.apply:
            print("Preview only. No changes made.")
            return 0

        phrase = f"CONFIRM {args.portfolio_id} {args.currency}"
        if preview.summary["paused_alert_ids"]:
            print("Keep these alerts paused until the listing, quote currency and FX requirements are verified.")
        if input(f"To confirm the original currency of this legacy book, type {phrase}: ") != phrase:
            raise ValueError("Confirmation did not match. No changes made.")

        # Never hold a transaction while the operator is reading the preview.
        with SessionLocal.begin() as db:
            if db.get_bind().dialect.name == "sqlite":
                db.execute(text("BEGIN IMMEDIATE"))
            if review(db, *key, lock=True) != preview:
                raise ValueError("Portfolio changed since preview. Review it again.")
            book = db.get(VirtualPortfolio, args.portfolio_id)
            book.base_currency = args.currency
            log_audit(db, EVENT, "virtual_portfolio", book.id, {
                "previous_currency": preview.summary["current_currency"],
                "confirmed_currency": args.currency, "conversion": False, "source": "offline_operator",
            }, user_id=book.user_id, commit=False)
        print(f"Confirmed {args.currency}. All amounts are unchanged.")
        return 0
    except (EOFError, KeyboardInterrupt):
        print("Confirmation cancelled.", file=sys.stderr)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
    except SQLAlchemyError:
        print("Database operation failed. Verify the schema and audit log before retrying.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
