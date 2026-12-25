from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.api.deps import get_db
from backend.auth.deps import get_current_user
from backend.models import StrategyBlend
from backend.portfolio_lab import routes
from backend.portfolio_lab.schemas import StrategyBlendCreate
from backend.shared.db import Base

_USER = SimpleNamespace(id="user-1", role="trader")


def test_empty_blend_is_rejected() -> None:
    with pytest.raises(HTTPException) as exc:
        asyncio.run(routes.create_blend(StrategyBlendCreate(name="QA-empty", strategies_json=[]), current_user=_USER))
    assert exc.value.status_code == 422


def test_owner_can_delete_blend_and_others_cannot() -> None:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Session = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(bind=engine)
    with Session() as db:
        db.add(StrategyBlend(id="QA-b1", owner_id="user-1", name="QA-blend", strategies_json=[{"model_key": "sma_crossover", "weight": 1}], blend_method="WEIGHTED_SUM_RETURNS"))
        db.add(StrategyBlend(id="QA-b2", owner_id="someone-else", name="QA-other", strategies_json=[], blend_method="WEIGHTED_SUM_RETURNS"))
        db.commit()

    app = FastAPI()
    app.include_router(routes.router, prefix="/api")

    def _db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: _USER
    client = TestClient(app)
    assert client.delete("/api/portfolio-lab/blends/QA-b2").status_code == 404
    assert client.delete("/api/portfolio-lab/blends/QA-b1").json() == {"status": "deleted", "id": "QA-b1"}
    assert client.delete("/api/portfolio-lab/blends/QA-b1").status_code == 404
    with Session() as db:
        assert {row.id for row in db.query(StrategyBlend).all()} == {"QA-b2"}
