"""Regression tests for QA fix batch 1 (export, reports, alerts, pair trading, journal, failover, insights)."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.api.deps import get_db
from backend.auth.deps import get_current_user
from backend.models import Holding, WatchlistItem
from backend.models.core import WatchlistORM
from backend.shared.db import Base

USER = "qa-user-1"


@pytest.fixture()
def session_factory():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = factory()
    db.add(Holding(user_id=USER, ticker="AAPL", quantity=3, avg_buy_price=150.0, buy_date="2025-01-02"))
    db.add(WatchlistItem(user_id=USER, watchlist_name="legacy", ticker="MSFT"))
    db.add(WatchlistORM(user_id=USER, name="Core", symbols_json=["RELIANCE", "TCS"]))
    db.add(Holding(user_id="someone-else", ticker="XOM", quantity=1, avg_buy_price=1.0, buy_date="2025-01-02"))
    db.commit()
    db.close()
    yield factory
    engine.dispose()


def _client(router, factory, user_id: str = USER) -> TestClient:
    app = FastAPI()
    app.include_router(router, prefix="/api")

    def _db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=user_id, role="admin")
    return TestClient(app)


# --- risk-tools-1: data export -------------------------------------------------

def test_export_csv_contains_real_user_rows(session_factory):
    from backend.api.routes import export

    res = _client(export.router, session_factory).get("/api/export/positions", params={"format": "csv"})
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    body = res.text
    assert "mock" not in body
    assert "AAPL" in body and "XOM" not in body


def test_export_watchlist_includes_multi_watchlists(session_factory):
    from backend.api.routes import export

    body = _client(export.router, session_factory).get("/api/export/watchlist").text
    assert "RELIANCE" in body and "TCS" in body and "MSFT" in body


def test_export_xlsx_and_pdf_are_real_files(session_factory):
    from backend.api.routes import export

    client = _client(export.router, session_factory)
    xlsx = client.get("/api/export/positions", params={"format": "xlsx"})
    assert xlsx.status_code == 200
    assert xlsx.content[:2] == b"PK"
    assert "spreadsheetml" in xlsx.headers["content-type"]
    pdf = client.get("/api/export/positions", params={"format": "pdf"})
    assert pdf.status_code == 200
    assert pdf.content[:4] == b"%PDF"
    assert pdf.headers["content-type"] == "application/pdf"


def test_export_rejects_unknown_dataset_and_format(session_factory):
    from backend.api.routes import export

    client = _client(export.router, session_factory)
    assert client.get("/api/export/nope").status_code == 404
    assert client.get("/api/export/positions", params={"format": "docx"}).status_code == 400


# --- risk-tools-11: scheduled reports -----------------------------------------

def _reports_client() -> TestClient:
    from backend.reports.routes import router

    app = FastAPI()
    app.include_router(router, prefix="/api")
    return TestClient(app)


def test_scheduled_report_rejects_invalid_email():
    res = _reports_client().post(
        "/api/reports/scheduled",
        json={"report_type": "QA-report", "frequency": "daily", "email": "not-an-email", "data_type": "positions"},
    )
    assert res.status_code == 422
    assert "valid email" in res.text


def test_scheduled_reports_persist_and_deliver(tmp_path, monkeypatch):
    from backend.reports import scheduler as sched

    store = tmp_path / "schedules.json"
    svc = sched.ScheduledReportsService(store_path=store)
    try:
        cfg = svc.upsert("QA-report", "weekly", "qa@example.com", "positions", user_id=USER)
        assert store.exists()
        reloaded = sched.ScheduledReportsService(store_path=store)
        assert [c.id for c in reloaded.list(user_id=USER)] == [cfg.id]
        assert reloaded.list(user_id="other-user") == []

        sent = {}
        monkeypatch.setattr(reloaded, "build_attachment", lambda c: ("positions.csv", b"ticker\nAAPL\n"))
        monkeypatch.setattr(reloaded, "send_email", lambda *a: sent.setdefault("args", a))
        assert reloaded.deliver(cfg.id) is True
        assert sent["args"][0] == "qa@example.com" and sent["args"][4] == b"ticker\nAAPL\n"
        assert reloaded.get(cfg.id).last_status == "sent"

        monkeypatch.setattr(reloaded, "send_email", lambda *a: (_ for _ in ()).throw(RuntimeError("SMTP configuration missing")))
        assert reloaded.deliver(cfg.id) is False
        assert sched.ScheduledReportsService(store_path=store).get(cfg.id).last_error == "SMTP configuration missing"
        reloaded.stop()
        assert reloaded.delete(cfg.id) is True
        assert sched.ScheduledReportsService(store_path=store).list() == []
    finally:
        svc.stop()


def test_scheduled_reports_list_reports_delivery_configuration(monkeypatch):
    for key in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"):
        monkeypatch.delenv(key, raising=False)
    assert _reports_client().get("/api/reports/scheduled").json()["delivery_configured"] is False


# --- markets-4: POST /api/reports/generate ------------------------------------

def test_generate_stock_report_returns_pdf(monkeypatch):
    from backend.api.routes import stocks
    from backend.core.models import StockSnapshot

    async def fake_get_stock(ticker):
        return StockSnapshot(ticker=ticker, symbol=ticker, company_name="Reliance Industries", current_price=1228.8, pe=24.1)

    monkeypatch.setattr(stocks, "get_stock", fake_get_stock)
    res = _reports_client().post("/api/reports/generate", json={"type": "stock", "params": {"ticker": "reliance"}})
    assert res.status_code == 200, res.text
    assert res.headers["content-type"] == "application/pdf"
    assert res.content[:4] == b"%PDF"
    assert 'filename="Report_RELIANCE.pdf"' in res.headers["content-disposition"]


def test_generate_stock_report_errors_are_explicit(monkeypatch):
    from backend.api.routes import stocks
    from backend.core.models import StockSnapshot

    async def empty_stock(ticker):
        return StockSnapshot(ticker=ticker, symbol=ticker)

    monkeypatch.setattr(stocks, "get_stock", empty_stock)
    client = _reports_client()
    assert client.post("/api/reports/generate", json={"type": "stock", "params": {}}).status_code == 400
    missing = client.post("/api/reports/generate", json={"type": "stock", "params": {"ticker": "QQZZ"}})
    assert missing.status_code == 404 and "No data" in missing.json()["detail"]


def _bare_client(router, factory, user_id: str = USER) -> TestClient:
    app = FastAPI()
    app.include_router(router)

    def _db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=user_id, role="admin")
    return TestClient(app)


# --- research-9: journal timestamps keep their instant -----------------------

def test_journal_entry_time_roundtrips_as_utc(session_factory):
    from datetime import datetime, timezone

    from backend.api.routes import journal

    client = _bare_client(journal.router, session_factory)
    # 10:00 IST == 04:30 UTC; the browser sends toISOString().
    res = client.post(
        "/api/journal",
        json={"symbol": "QA-TCS", "direction": "LONG", "entry_date": "2026-12-10T04:30:00.000Z", "entry_price": 100, "quantity": 1},
    )
    assert res.status_code in (200, 201), res.text
    entry = res.json()["entry"]
    assert entry["entry_date"] == "2026-12-10T04:30:00Z"
    parsed = datetime.fromisoformat(entry["entry_date"].replace("Z", "+00:00"))
    assert parsed == datetime(2026, 12, 10, 4, 30, tzinfo=timezone.utc)

    # Offset-bearing input is converted, not truncated, and exit comparisons don't mix aware/naive.
    upd = client.put(
        f"/api/journal/{entry['id']}",
        json={"entry_date": "2026-12-10T10:00:00+05:30", "exit_date": "2026-12-10T11:00:00+05:30", "exit_price": 101},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["entry"]["entry_date"] == "2026-12-10T04:30:00Z"
    assert upd.json()["entry"]["exit_date"] == "2026-12-10T05:30:00Z"


# --- risk-tools-9: pair trading unknown symbol is a 4xx ------------------------

def test_pair_test_unknown_symbol_returns_404(monkeypatch):
    import pandas as pd

    from backend.api.routes import pair_trading

    async def fake_frame(symbols, period):
        idx = pd.date_range("2025-01-01", periods=60, freq="D")
        return pd.DataFrame({"SPY": range(60)}, index=idx).astype(float)

    monkeypatch.setattr(pair_trading, "_load_close_frame", fake_frame)
    app = FastAPI()
    app.include_router(pair_trading.router)
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=USER, role="admin")
    client = TestClient(app)
    res = client.post("/api/pairs/test", json={"symbol1": "NOTREALXX", "symbol2": "SPY"})
    assert res.status_code == 404
    assert res.json()["detail"] == "No price history found for: NOTREALXX"
    same = client.post("/api/pairs/test", json={"symbol1": "SPY", "symbol2": "spy"})
    assert same.status_code == 400


# --- markets-14 / risk-tools-13: AI unavailable names the providers tried ----

def test_insight_unavailable_names_openrouter_not_lm_studio_hint(monkeypatch):
    import asyncio

    from backend.services import llm_insights
    from backend.services.lm_studio_client import LMStudioError

    class RateLimited(Exception):
        status_code = 429

    class Provider:
        model = "x"

        async def complete(self, *a, **k):
            raise RateLimited("Too Many Requests")

    class Client:
        async def chat(self, *a, **k):
            raise LMStudioError("LM Studio request failed: All connection attempts failed")

    monkeypatch.setattr(llm_insights, "get_settings", lambda: SimpleNamespace(lm_studio_enabled=True, lm_studio_model="m", openrouter_api_key="sk"))
    monkeypatch.setattr(llm_insights, "get_llm_provider", lambda **k: Provider())
    monkeypatch.setattr(llm_insights, "get_lm_studio_client", lambda: Client())
    out = asyncio.run(llm_insights.run_insight("s", "u", subject="AI {scope} analysis", subject_vars={"scope": "global markets"}))
    assert out["engine"] == "unavailable"
    assert out["summary"].startswith("AI global markets analysis is unavailable")
    assert "OpenRouter rate limited" in out["summary"]
    assert "start LM Studio" not in out["summary"]
    assert [a["reason"] for a in out["unavailable"]["attempts"]] == ["rate_limited", "unreachable"]
    assert out["unavailable"]["subject"] == "AI {scope} analysis"


def test_insight_unavailable_openrouter_only(monkeypatch):
    import asyncio

    from backend.services import llm_insights

    class Provider:
        model = "x"

        async def complete(self, *a, **k):
            raise RuntimeError("OpenRouter HTTP 429: rate limit exceeded")

    monkeypatch.setattr(llm_insights, "get_settings", lambda: SimpleNamespace(lm_studio_enabled=False, lm_studio_model="m", openrouter_api_key="sk"))
    monkeypatch.setattr(llm_insights, "get_llm_provider", lambda **k: Provider())
    out = asyncio.run(llm_insights.run_insight("s", "u", subject="AI risk analysis"))
    assert out["summary"] == "AI risk analysis is unavailable - OpenRouter rate limited. Try again in a moment."


# --- markets-12: empty answers are not provider successes ---------------------

def test_failover_does_not_stamp_success_on_empty_results():
    import asyncio

    from backend.core.failover import FailoverSlot, call_with_failover

    class Empty:
        async def get_quote(self, symbol):
            return None

    class Real:
        async def get_quote(self, symbol):
            return {"price": 1.0}

    kite, yahoo = FailoverSlot("kite", Empty()), FailoverSlot("yahoo", Real(), priority=1)
    out = asyncio.run(call_with_failover([kite, yahoo], "get_quote", "X", failure_threshold=3, cooldown_seconds=30))
    assert out == {"price": 1.0}
    assert kite.last_success_at is None and yahoo.last_success_at is not None

    alone = FailoverSlot("alpaca", Empty())
    seen = []
    assert asyncio.run(call_with_failover([alone], "get_quote", "X", failure_threshold=3, cooldown_seconds=30, on_success=seen.append)) is None
    assert alone.last_success_at is None and alone.failures == 0 and seen == [alone]
