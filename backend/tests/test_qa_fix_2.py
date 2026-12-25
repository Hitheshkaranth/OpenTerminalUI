"""Regression tests for QA fix batch 2 (mutual funds, crypto derivatives, alpha zoo, plugins,
paper symbols, Model Lab run status, research-autopilot hypothesis delete)."""

from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace

import pandas as pd
import pytest

from backend.equity.services.mutual_funds import MutualFund, _parse_amfi_nav_text, _top_fund_candidates

# ---------------------------------------------------------------- mutual funds (research-2)

NAV_8_COLUMNS = """Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date

Open Ended Schemes(Equity Scheme - Large Cap Fund)

Axis Mutual Fund

135762;INF846K01WO1;-;Axis Bluechip Fund;Direct Plan;Growth Option;31.4089;24-Dec-2026
135765;INF846K01WP8;-;Axis Bluechip Fund;Direct Plan;IDCW Option;28.9332;24-Dec-2026
135770;INF846K01WQ6;-;Axis Bluechip Fund;Regular Plan;Growth Option;27.1000;24-Dec-2026
"""

NAV_6_COLUMNS = """Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date
Open Ended Schemes(Debt Scheme - Liquid Fund)
HDFC Mutual Fund
100001;INF179K01AA1;INF179K01AB9;HDFC Liquid Fund - Growth;4500.25;24-Dec-2026
"""


def test_amfi_parser_reads_current_eight_column_layout() -> None:
    rows = _parse_amfi_nav_text(NAV_8_COLUMNS)
    assert [r.scheme_code for r in rows] == [135762, 135765, 135770]
    first = rows[0]
    assert first.nav == pytest.approx(31.4089)
    assert first.nav_date.isoformat() == "2026-12-24"
    assert first.scheme_name == "Axis Bluechip Fund - Direct Plan - Growth Option"
    assert first.fund_house == "Axis Mutual Fund"
    assert first.isin_div_payout == "INF846K01WO1"
    assert first.isin_growth is None  # "-" means no ISIN
    # The category lives in the "Open Ended Schemes(...)" header line.
    assert first.scheme_category == "Equity"
    assert first.scheme_sub_category == "Large Cap Fund"


def test_amfi_parser_still_reads_legacy_six_column_layout() -> None:
    [row] = _parse_amfi_nav_text(NAV_6_COLUMNS)
    assert row.scheme_code == 100001
    assert row.nav == pytest.approx(4500.25)
    assert row.scheme_name == "HDFC Liquid Fund - Growth"
    assert row.scheme_category == "Debt"


def test_top_fund_candidates_prefer_one_direct_growth_variant_per_scheme() -> None:
    rows = _parse_amfi_nav_text(NAV_8_COLUMNS)
    assert _top_fund_candidates(rows, cap=10) == [135762]
    many = [
        MutualFund(scheme_code=i, scheme_name=f"Fund {i} - Direct Plan - Growth", nav=1.0, nav_date=rows[0].nav_date,
                   fund_house="X", scheme_type="t", scheme_category="Equity", scheme_sub_category="Large Cap Fund")
        for i in range(50)
    ]
    assert len(_top_fund_candidates(many, cap=30)) == 30


# ---------------------------------------------------------------- crypto derivatives (macro-shell-1)


def test_crypto_derivatives_are_bounded_stable_and_labelled(monkeypatch) -> None:
    from backend.api.routes import crypto
    from backend.realtime.binance_ws import get_binance_derivatives_state
    from backend.tests.test_crypto_routes import _patch_fetcher

    _patch_fetcher(monkeypatch)
    get_binance_derivatives_state().reset()

    first = asyncio.run(crypto.crypto_derivatives(limit=5))
    second = asyncio.run(crypto.crypto_derivatives(limit=5))
    third = asyncio.run(crypto.crypto_derivatives(limit=5))

    assert first["source"] == "estimated"
    # Repeated requests must not accumulate liquidations.
    for a, b, c in zip(first["items"], second["items"], third["items"]):
        assert a["liquidations_24h"] == pytest.approx(b["liquidations_24h"]) == pytest.approx(c["liquidations_24h"])
        assert a["open_interest_usd"] == pytest.approx(c["open_interest_usd"])
    # Requests must not pollute the real stream state either.
    assert get_binance_derivatives_state().has_data() is False

    caps = {row.symbol: row.market_cap for row in asyncio.run(crypto._load_rows(limit=60))}
    for item in first["items"]:
        cap = caps[item["symbol"]]
        if cap > 0:
            assert item["open_interest_usd"] < cap * 0.1
        assert item["liquidations_24h"] <= item["open_interest_usd"] * 0.05 + 1e-6
        assert item["liquidations_24h"] == pytest.approx(item["long_liquidations_24h"] + item["short_liquidations_24h"])


# ---------------------------------------------------------------- alpha zoo (research-3)


def test_alpha_zoo_evaluation_does_not_block_the_event_loop(monkeypatch) -> None:
    from backend.alpha_zoo import evaluate as ev

    index = pd.date_range("2025-01-01", periods=5)
    frame = pd.DataFrame({"Close": [1.0] * 5}, index=index)

    async def fake_fetch(symbol: str, range_str: str):
        return symbol, frame

    def slow_evaluate(panels, factors, forward_days):
        time.sleep(0.6)  # CPU-bound work stand-in
        return [{"factor_id": "x"}]

    monkeypatch.setattr(ev, "_fetch_symbol", fake_fetch)
    monkeypatch.setattr(ev, "_has_enough_rows", lambda frame, forward_days: True)
    monkeypatch.setattr(ev, "_build_panels", lambda frames: {"close": pd.DataFrame({"A": [1.0] * 5}, index=index)})
    monkeypatch.setattr(ev, "_evaluate_on_panels", slow_evaluate)

    async def scenario():
        ticks = 0

        async def heartbeat():
            nonlocal ticks
            while True:
                await asyncio.sleep(0.05)
                ticks += 1

        beat = asyncio.create_task(heartbeat())
        result = await ev.evaluate(ev.EvaluateRequest(symbols=["A", "B"]))
        beat.cancel()
        return result, ticks

    result, ticks = asyncio.run(scenario())
    assert result["results"] == [{"factor_id": "x"}]
    assert ticks >= 5, "the event loop was blocked while factors were evaluated"


# ---------------------------------------------------------------- plugins (risk-tools-2)


@pytest.fixture()
def single_plugin(tmp_path, monkeypatch):
    from backend.tests.test_plugin_runtime import _write_plugin

    package = f"otplugqa_{tmp_path.name.replace('-', '_')}"
    _write_plugin(tmp_path, package, "good_plugin", ["read_quotes"])
    monkeypatch.syspath_prepend(str(tmp_path))
    return tmp_path


def test_reload_keeps_a_disabled_plugin_disabled(single_plugin) -> None:
    from backend.plugins.loader import PluginLoader

    loader = PluginLoader(str(single_plugin))
    loader.discover()
    rec = asyncio.run(loader.reload("good_plugin@1.0.0"))
    assert rec.enabled is False
    assert rec.instance is None


def test_reload_keeps_an_enabled_plugin_enabled_with_its_owner(single_plugin) -> None:
    from backend.plugins.loader import PluginLoader

    loader = PluginLoader(str(single_plugin))
    loader.discover()

    async def scenario():
        await loader.enable("good_plugin@1.0.0", user_id="admin-1")
        return await loader.reload("good_plugin@1.0.0")

    rec = asyncio.run(scenario())
    assert rec.enabled is True
    assert rec.instance._ot_context.user_id == "admin-1"


# ---------------------------------------------------------------- paper symbols (research-4)


def test_paper_bare_symbols_follow_the_portfolio_currency() -> None:
    from backend.api.routes.paper import _qualify_paper_symbol

    assert _qualify_paper_symbol("RELIANCE", "INR") == "NSE:RELIANCE"
    assert _qualify_paper_symbol("AAPL", "USD") == "AAPL"
    assert _qualify_paper_symbol("NASDAQ:AAPL", "INR") == "NASDAQ:AAPL"
    assert _qualify_paper_symbol("TCS.NS", "USD") == "TCS.NS"
    assert _qualify_paper_symbol("RELIANCE", None) == "NSE:RELIANCE"


# ---------------------------------------------------------------- Model Lab status (fno-backtest-7)


def test_listing_syncs_queued_model_lab_runs(monkeypatch) -> None:
    from backend.model_lab import service as ml

    statuses = {"bt_done": "done", "bt_running": "running", "bt_failed": "failed"}

    class FakeJobs:
        async def get_status(self, run_id, user_id=None):
            return {"run_id": run_id, "status": statuses[run_id]}

    monkeypatch.setattr(ml, "get_backtest_job_service", lambda: FakeJobs())

    class FakeDb:
        commits = 0

        def commit(self):
            self.commits += 1

    rows = [
        SimpleNamespace(status="queued", backtest_run_id="bt_done", finished_at=None),
        SimpleNamespace(status="queued", backtest_run_id="bt_running", finished_at=None),
        SimpleNamespace(status="running", backtest_run_id="bt_failed", finished_at=None),
        SimpleNamespace(status="succeeded", backtest_run_id="bt_missing", finished_at="x"),
    ]
    db = FakeDb()
    asyncio.run(ml.ModelLabService().sync_run_statuses(db, rows))
    assert [r.status for r in rows] == ["succeeded", "running", "failed", "succeeded"]
    assert rows[0].finished_at and rows[2].finished_at
    assert db.commits == 3


# ---------------------------------------------------------------- research autopilot (research-20)


def test_delete_saved_hypothesis_removes_it_and_its_runs(monkeypatch) -> None:
    from fastapi import HTTPException
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from backend.api.routes import research_autopilot as route
    from backend.models import User
    from backend.research_autopilot import service
    from backend.research_autopilot.models import ResearchAutopilotHypothesis, ResearchAutopilotRun
    from backend.shared.db import Base

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[User.__table__, ResearchAutopilotHypothesis.__table__, ResearchAutopilotRun.__table__])
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(service, "_db_session", lambda: Session())

    seed = Session()
    seed.add_all([
        ResearchAutopilotHypothesis(id="h-mine", user_id="u1", statement="QA- mine", spec_json={}, verdict_json={}),
        ResearchAutopilotHypothesis(id="h-other", user_id="u2", statement="QA- other", spec_json={}, verdict_json={}),
        ResearchAutopilotRun(id="r1", hypothesis_id="h-mine", result_json={}),
    ])
    seed.commit()
    seed.close()

    me = SimpleNamespace(id="u1")
    assert asyncio.run(route.delete_saved("h-mine", current_user=me)) == {"deleted": "h-mine"}
    with pytest.raises(HTTPException) as other:
        asyncio.run(route.delete_saved("h-other", current_user=me))
    assert other.value.status_code == 404

    check = Session()
    assert check.query(ResearchAutopilotHypothesis).filter_by(id="h-mine").first() is None
    assert check.query(ResearchAutopilotRun).filter_by(hypothesis_id="h-mine").count() == 0
    assert check.query(ResearchAutopilotHypothesis).filter_by(id="h-other").first() is not None
    check.close()
