"""Offline correction uses the migrated schema and never touches a live database."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from backend.models import (
    AgentProposal, AlertORM, AuditLogORM, User, VirtualOrder, VirtualPortfolio, VirtualPosition, VirtualTrade,
)
from backend.shared.db import Base
from scripts import confirm_paper_currency as cli

ARGS = ["--owner-id", "one", "--portfolio-id", "book", "--currency", "USD"]


@pytest.fixture
def sessions(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'books.db'}")
    models = (User, VirtualPortfolio, VirtualOrder, VirtualPosition, VirtualTrade, AuditLogORM, AgentProposal, AlertORM)
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    factory = sessionmaker(engine)
    monkeypatch.setattr(cli, "SessionLocal", factory)
    with factory.begin() as db:
        for owner in ("one", "two"):
            db.add(User(id=owner, email=f"{owner}@example.com", hashed_password="unused"))
        db.flush()
        for key, owner in [("book", "one"), ("other", "one"), ("foreign", "two")]:
            db.add(VirtualPortfolio(id=key, user_id=owner, name="Duplicate name",
                                    initial_capital=1000, current_cash=1000, base_currency="INR"))
    yield factory
    engine.dispose()


def apply(monkeypatch, reply="CONFIRM book USD", args=ARGS):
    monkeypatch.setattr("builtins.input", lambda _: reply)
    return cli.main([*args, "--apply"])


def unchanged(sessions):
    with sessions() as db:
        assert set(db.scalars(select(VirtualPortfolio.base_currency))) == {"INR"}
        assert db.query(AuditLogORM).count() == 0


def fill(db, symbol="NASDAQ:AAPL", metadata=None):
    db.get(VirtualPortfolio, "book").current_cash = 799
    db.add(VirtualOrder(id="order", portfolio_id="book", symbol=symbol, side="buy", quantity=2,
                        fill_price=100, status="filled", commission=1, signal_metadata=metadata or {}))
    db.flush()
    db.add(VirtualPosition(portfolio_id="book", symbol=symbol, quantity=2, avg_entry_price=100))
    db.add(VirtualTrade(order_id="order", portfolio_id="book", symbol=symbol, quantity=2, price=100, side="buy"))


def test_preview_is_read_only(sessions, capsys):
    with sessions.begin() as db:
        fill(db)
    assert cli.main(ARGS) == 0
    output = capsys.readouterr().out
    for value in ("NASDAQ:AAPL", "Duplicate name", "799", "1000", "Preview only", "No FX conversion"):
        assert value in output
    unchanged(sessions)


def test_only_selected_book_changes_and_audit_is_scoped(sessions, monkeypatch):
    with sessions.begin() as db:
        fill(db)
    assert apply(monkeypatch) == 0
    with sessions() as db:
        book = db.get(VirtualPortfolio, "book")
        assert (book.base_currency, book.current_cash, book.initial_capital) == ("USD", 799, 1000)
        assert db.get(VirtualPortfolio, "other").base_currency == "INR"
        assert db.get(VirtualPortfolio, "foreign").base_currency == "INR"
        assert db.query(VirtualPosition).one().avg_entry_price == 100
        assert db.query(VirtualOrder).one().commission == 1
        assert db.query(VirtualTrade).one().price == 100
        event = db.query(AuditLogORM).one()
        assert (event.user_id, event.entity_id, event.event_type) == ("one", "book", cli.EVENT)
        assert event.payload_json["confirmed_currency"] == "USD"
        assert event.payload_json["conversion"] is False
    assert apply(monkeypatch) == 1


def test_confirm_inr_once(sessions, monkeypatch):
    with sessions.begin() as db:
        fill(db, "NSE:TCS")
    assert apply(monkeypatch, "CONFIRM book INR", [*ARGS[:-1], "INR"]) == 0
    assert apply(monkeypatch) == 1
    with sessions() as db:
        assert db.get(VirtualPortfolio, "book").base_currency == "INR"
        assert db.query(AuditLogORM).one().payload_json["confirmed_currency"] == "INR"


@pytest.mark.parametrize("reply", ["", "yes", "CONFIRM other USD", "CONFIRM book INR"])
def test_exact_confirmation_required(sessions, monkeypatch, reply):
    assert apply(monkeypatch, reply) == 1
    unchanged(sessions)


def test_eof_cancels(sessions, monkeypatch):
    def cancel(_):
        raise EOFError
    monkeypatch.setattr("builtins.input", cancel)
    assert cli.main([*ARGS, "--apply"]) == 1
    unchanged(sessions)


def test_wrong_owner_unknown_id_and_unsupported_currency(sessions, monkeypatch):
    for key in ("foreign", "missing"):
        assert apply(monkeypatch, f"CONFIRM {key} USD", [*ARGS[:3], key, *ARGS[4:]]) == 1
    with pytest.raises(SystemExit):
        cli.main([*ARGS[:-1], "EUR", "--apply"])
    unchanged(sessions)


def test_already_explicit_non_inr_book_is_protected(sessions, monkeypatch):
    with sessions.begin() as db:
        db.get(VirtualPortfolio, "book").base_currency = "GBP"
    assert apply(monkeypatch) == 1
    with sessions() as db:
        assert db.get(VirtualPortfolio, "book").base_currency == "GBP"
        assert db.query(AuditLogORM).count() == 0


@pytest.mark.parametrize("status", ["pending", "open", "partially_filled", "unknown"])
def test_unsettled_orders_block_confirmation(sessions, monkeypatch, status):
    with sessions.begin() as db:
        db.add(VirtualOrder(portfolio_id="book", symbol="AAPL", quantity=1, side="buy", status=status))
    assert apply(monkeypatch) == 1
    unchanged(sessions)


@pytest.mark.parametrize("kind, status, key", [
    ("paper_order", "pending", "book"), ("rebalance", "executing", None),
])
def test_unresolved_proposals_block_confirmation(sessions, monkeypatch, kind, status, key):
    with sessions.begin() as db:
        db.add(AgentProposal(user_id="one", summary="test", rationale="test", type=kind, status=status, payload={"portfolio_id": key},
                             expires_at=datetime.now(timezone.utc) + timedelta(days=1)))
    assert apply(monkeypatch) == 1
    unchanged(sessions)


@pytest.mark.parametrize("symbol", ["NSE:TCS", "BSE:INFY", "TCS.NS", "RELIANCE.BO", "LSE:ABC", "X:A", "bad"])
def test_foreign_or_unknown_listing_needs_reconciliation(sessions, monkeypatch, symbol):
    with sessions.begin() as db:
        fill(db, symbol)
    assert apply(monkeypatch) == 1
    unchanged(sessions)


def test_bare_symbol_cannot_be_confirmed_by_typing_its_name(sessions, monkeypatch):
    with sessions.begin() as db:
        fill(db, "AAPL")
    assert apply(monkeypatch) == 1
    assert apply(monkeypatch, "CONFIRM book USD BARE AAPL") == 1
    unchanged(sessions)


def add_alert(db, status="active", owner="one", key="book", kind="paper_order"):
    db.add(AlertORM(
        id="alert", user_id=owner, symbol="NSE:TCS", condition_type="price_above",
        status=status, max_triggers=1, delivery_config={"actions": [
            {"type": "add_to_watchlist"},
            {"type": kind, "portfolio_id": key, "side": "buy", "quantity": 1},
        ]},
    ))


def test_one_shot_alert_must_be_paused_even_for_empty_book(sessions, monkeypatch, capsys):
    with sessions.begin() as db:
        add_alert(db)
    assert apply(monkeypatch) == 1
    assert "Pause" in capsys.readouterr().err
    unchanged(sessions)
    with sessions.begin() as db:
        alert = db.get(AlertORM, "alert")
        assert alert.status == "active" and alert.trigger_count == 0
        alert.status = "paused"
    assert apply(monkeypatch) == 0
    assert '"paused_alert_ids": [' in capsys.readouterr().out
    with sessions() as db:
        assert db.get(AlertORM, "alert").status == "paused"


@pytest.mark.parametrize("options", [
    {"owner": "two"}, {"key": "other"}, {"kind": "webhook"}, {"status": "expired"},
])
def test_unrelated_alerts_do_not_block_correction(sessions, monkeypatch, options):
    with sessions.begin() as db:
        add_alert(db, **options)
    assert apply(monkeypatch) == 0


def test_alert_enabled_after_preview_blocks_correction(sessions, monkeypatch):
    def enable(_):
        with sessions.begin() as db:
            db.get(AlertORM, "alert").status = "active"
        return "CONFIRM book USD"

    with sessions.begin() as db:
        add_alert(db, status="paused")
    monkeypatch.setattr("builtins.input", enable)
    assert cli.main([*ARGS, "--apply"]) == 1
    unchanged(sessions)


def test_confirmation_without_relabel_does_not_change_alerts(sessions, monkeypatch):
    with sessions.begin() as db:
        add_alert(db)
    assert apply(monkeypatch, "CONFIRM book INR", [*ARGS[:-1], "INR"]) == 0
    with sessions() as db:
        assert db.get(AlertORM, "alert").status == "active"


def test_prior_fx_blocks_relabel_without_disclosing_metadata(sessions, monkeypatch, capsys):
    with sessions.begin() as db:
        fill(db, metadata={"fill_preflight": {"fx": {"private": 1}}})
    assert apply(monkeypatch) == 1
    output = capsys.readouterr()
    assert "private" not in output.out + output.err
    unchanged(sessions)


@pytest.mark.parametrize("change", ["cash", "trade", "order", "position"])
def test_stale_preview_is_rejected(sessions, monkeypatch, change):
    with sessions.begin() as db:
        fill(db)

    def mutate(_):
        with sessions.begin() as db:
            if change == "cash":
                db.get(VirtualPortfolio, "book").current_cash = 100
            elif change == "trade":
                db.query(VirtualTrade).one().price = 101
            elif change == "order":
                db.query(VirtualOrder).one().commission = 9
            else:
                db.query(VirtualPosition).one().avg_entry_price = 95
        return "CONFIRM book USD"

    monkeypatch.setattr("builtins.input", mutate)
    assert cli.main([*ARGS, "--apply"]) == 1
    unchanged(sessions)


def test_audit_failure_rolls_back_currency(sessions, monkeypatch):
    def fail(db, *args, **kwargs):
        db.flush()
        raise IntegrityError("audit", {}, Exception("failed"))
    monkeypatch.setattr(cli, "log_audit", fail)
    assert apply(monkeypatch) == 1
    unchanged(sessions)


def test_nonblocking_proposals_and_empty_book(sessions, monkeypatch):
    with sessions.begin() as db:
        for owner, key, days in [("one", "other", 1), ("two", None, 1), ("one", "book", -1)]:
            db.add(AgentProposal(user_id=owner, summary="test", rationale="test", type="paper_order",
                                 payload={"portfolio_id": key}, status="pending",
                                 expires_at=datetime.now(timezone.utc) + timedelta(days=days)))
    assert apply(monkeypatch) == 0
    with sessions() as db:
        assert db.get(VirtualPortfolio, "book").base_currency == "USD"
        assert db.get(VirtualPortfolio, "book").current_cash == 1000


@pytest.mark.parametrize("missing", ["trade", "position_history", "wrong_symbol", "amount"])
def test_unreconciled_history(sessions, monkeypatch, missing):
    with sessions.begin() as db:
        fill(db)
        db.flush()
        if missing == "trade":
            db.query(VirtualTrade).delete()
        elif missing == "position_history":
            db.query(VirtualPosition).one().symbol = "NYSE:IBM"
        elif missing == "wrong_symbol":
            db.query(VirtualTrade).one().symbol = "NYSE:IBM"
        else:
            db.query(VirtualTrade).one().price = 7900
    assert apply(monkeypatch) == 1
    unchanged(sessions)


def test_second_confirmation_while_prompt_open(sessions, monkeypatch):
    def confirm_elsewhere(_):
        with monkeypatch.context() as nested:
            assert apply(nested, "CONFIRM book INR", [*ARGS[:-1], "INR"]) == 0
        return "CONFIRM book USD"

    monkeypatch.setattr("builtins.input", confirm_elsewhere)
    assert cli.main([*ARGS, "--apply"]) == 1
    with sessions() as db:
        assert db.get(VirtualPortfolio, "book").base_currency == "INR"
        assert db.query(AuditLogORM).one().payload_json["confirmed_currency"] == "INR"


@pytest.mark.parametrize("field", ["current_cash", "commission", "avg_entry_price", "quantity", "side"])
def test_inconsistent_balances_block_correction(sessions, monkeypatch, field):
    with sessions.begin() as db:
        fill(db)
        db.flush()
        if field == "current_cash":
            db.get(VirtualPortfolio, "book").current_cash += 1
        elif field == "commission":
            db.get(VirtualOrder, "order").commission = 10
        else:
            setattr(db.query(VirtualPosition).one(), field, "short" if field == "side" else 10)
    assert apply(monkeypatch) == 1
    unchanged(sessions)


@pytest.mark.parametrize("pnl, expected", [(9, 0), (10, 1)])
def test_sell_uses_original_basis_and_commission(sessions, monkeypatch, pnl, expected):
    with sessions.begin() as db:
        fill(db)
        db.flush()
        db.get(VirtualPortfolio, "book").current_cash += 109
        db.query(VirtualPosition).one().quantity = 1
        db.add(VirtualOrder(id="sell", portfolio_id="book", symbol="NASDAQ:AAPL", side="sell",
                            quantity=1, fill_price=110, commission=1, status="filled"))
        db.flush()
        db.add(VirtualTrade(order_id="sell", portfolio_id="book", symbol="NASDAQ:AAPL", side="sell",
                            quantity=1, price=110, pnl_realized=pnl,
                            timestamp=db.query(VirtualTrade).one().timestamp + timedelta(seconds=1)))
    assert apply(monkeypatch) == expected
    if expected:
        unchanged(sessions)
    else:
        with sessions() as db:
            assert db.get(VirtualPortfolio, "book").current_cash == 908
            assert db.query(VirtualTrade).filter_by(side="sell").one().pnl_realized == 9
