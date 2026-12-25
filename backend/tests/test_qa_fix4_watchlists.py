from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.api.routes import watchlists as routes
from backend.models import WatchlistORM


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    WatchlistORM.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


def test_duplicate_name_is_rejected_case_insensitively(db):
    owner = SimpleNamespace(id="owner")
    routes.create_watchlist(routes.WatchlistCreate(name="QA-watchlist"), db=db, current_user=owner)
    with pytest.raises(HTTPException) as exc:
        routes.create_watchlist(routes.WatchlistCreate(name="  qa-WATCHLIST "), db=db, current_user=owner)
    assert exc.value.status_code == 409
    assert db.query(WatchlistORM).count() == 1


def test_same_name_allowed_for_another_user(db):
    routes.create_watchlist(routes.WatchlistCreate(name="QA-shared"), db=db, current_user=SimpleNamespace(id="a"))
    routes.create_watchlist(routes.WatchlistCreate(name="QA-shared"), db=db, current_user=SimpleNamespace(id="b"))
    assert db.query(WatchlistORM).count() == 2


def test_rename_onto_existing_name_is_rejected_but_self_rename_ok(db):
    owner = SimpleNamespace(id="owner")
    first = routes.create_watchlist(routes.WatchlistCreate(name="QA-one"), db=db, current_user=owner)
    second = routes.create_watchlist(routes.WatchlistCreate(name="QA-two"), db=db, current_user=owner)
    with pytest.raises(HTTPException) as exc:
        routes.update_watchlist(second["id"], routes.WatchlistUpdate(name="qa-one"), db=db, current_user=owner)
    assert exc.value.status_code == 409
    assert routes.update_watchlist(first["id"], routes.WatchlistUpdate(name="QA-One"), db=db, current_user=owner)["name"] == "QA-One"
