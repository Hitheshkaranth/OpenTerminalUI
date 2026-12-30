from __future__ import annotations

import asyncio
import threading
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest

from backend.models.notification import Notification
from backend.research_dossiers import computed, scheduler
from backend.research_dossiers.conditions import evaluate_conditions
from backend.research_dossiers.models import ResearchDossier
from backend.tests.test_research_dossiers import URL, api, make  # noqa: F401 - api is a fixture

PERIOD = "2025-03-31"
CASE = {"growth": 0.08, "margin": 0.2, "ronic": 0.25, "fade_years": 10, "weight": 0.25}
VALUATION_CASE = {
    "saved_at": "2026-01-05T10:00:00Z", "price": 100.0, "price_currency": "INR", "statement_currency": "INR",
    "fiscal_end": PERIOD, "variant_view": "Margins hold longer than the market expects",
    "assumptions": {"model": "fcff", "discount_rate": 0.12, "terminal_growth": 0.04,
                    "cases": {"bear": CASE, "base": {**CASE, "weight": 0.5}, "bull": CASE}},
    "valuation": {"model": "fcff", "currency": "INR", "price": 100.0, "weighted_value": 110.5, "notes": []},
}


def condition(metric="roic", threshold=15, unit="%", **kwargs):
    return {"id": metric, "label": metric, "metric": metric, "operator": "gte", "threshold": threshold, "unit": unit,
            "period": None, "enabled": True, **kwargs}


def metric(key="roic", value=0.12, unit="fraction", status="ok", period=PERIOD):
    return {"key": key, "label": key.upper(), "value": value, "unit": unit, "series": [], "status": status, "missing": [],
            "formula": "NOPAT / average invested capital", "source": "yahoo", "period": period, "note": None}


def overview(*metrics, price=100.0):
    return {"price": price, "sections": [{"key": "returns", "title": "Returns", "metrics": list(metrics)}]}


def sourced(value=18, period=PERIOD, **kwargs):
    return {"id": "annual-report", "claim": "ROIC", "metric": "roic", "value": value, "unit": "%", "period": period,
            "published_at": "2025-06-01T00:00:00Z", "quote": "ROIC was 18%", "source_url": "https://example.com/ar", **kwargs}


@pytest.fixture
def provider(monkeypatch):
    """Stands in for build_overview: set ``result`` to an overview or an exception."""
    class Provider:
        result = overview(metric())
        calls: list[str] = []

    fake = Provider()
    fake.calls = []

    async def build(symbol):
        fake.calls.append(symbol)
        if isinstance(fake.result, Exception):
            raise fake.result
        return deepcopy(fake.result)

    monkeypatch.setattr(computed.underwriting, "build_overview", build)
    monkeypatch.setattr(computed, "_recent", {})
    return fake


def monitored(client, **kwargs):
    return make(client, monitoring_enabled=True, valuation_case=VALUATION_CASE,
                **{"thesis_conditions": [condition()], **kwargs})


def notifications(Session):
    with Session() as db:
        return db.query(Notification).count()


# --- valuation case ---

def test_case_round_trips_through_every_view(api):
    client, _, _ = api
    row = make(client, valuation_case=VALUATION_CASE)
    path = f"{URL}/{row['id']}"
    assert row["valuation_case"] == VALUATION_CASE
    newer = {**VALUATION_CASE, "price": 90.0}
    assert client.patch(path, json={"valuation_case": newer}).json()["valuation_case"] == newer
    revisions = client.get(path + "/revisions").json()["items"]
    assert [r["snapshot"]["valuation_case"]["price"] for r in revisions] == [90.0, 100.0]
    assert client.get(path + "/export").json()["dossier"]["valuation_case"] == newer
    token = client.post(path + "/share").json()["token"]
    assert client.get(f"{URL}/shared/{token}").json()["dossier"]["valuation_case"] == newer


def test_nullable_case_fields_and_clearing(api):
    client, _, _ = api
    case = {**VALUATION_CASE, "price": None, "price_currency": None, "statement_currency": None, "fiscal_end": None}
    row = make(client, valuation_case=case)
    assert row["valuation_case"] == case
    assert client.patch(f"{URL}/{row['id']}", json={"valuation_case": None}).json()["valuation_case"] is None


@pytest.mark.parametrize("change", [
    {"extra": 1}, {"price": -1}, {"saved_at": "yesterday"}, {"variant_view": "x" * 50001}, {"valuation": [1]},
    {"valuation": {"blob": "x" * 100_001}}, {"assumptions": {**VALUATION_CASE["assumptions"], "extra": 1}},
])
def test_invalid_case_rejected_on_create_and_update(api, change):
    client, _, _ = api
    bad = {**VALUATION_CASE, **change}
    assert client.post(URL, json={"title": "x", "symbol": "TCS", "valuation_case": bad}).status_code == 422
    row = make(client)
    assert client.patch(f"{URL}/{row['id']}", json={"valuation_case": bad}).status_code == 422


def test_non_finite_valuation_number_rejected():
    from backend.research_dossiers.schemas import ValuationCase
    with pytest.raises(ValueError, match="finite"):
        ValuationCase.model_validate({**VALUATION_CASE, "valuation": {"cases": [float("inf")]}})


def test_dossier_saved_before_these_fields_existed(api):
    client, _, Session = api
    row = make(client, evidence=[sourced()], thesis_conditions=[condition()])
    path = f"{URL}/{row['id']}"
    with Session() as db:
        stored = db.get(ResearchDossier, row["id"])
        assert "origin" not in stored.payload["evidence"][0]  # sourced evidence keeps its old stored shape
        stored.payload = {k: v for k, v in stored.payload.items() if k != "valuation_case"}
        db.commit()
    assert client.get(path).status_code == 200
    # Saving the same thesis again must not look like a change.
    assert client.patch(path, json={"thesis": row["thesis"]}).json()["revision"] == 1
    updated = client.patch(path, json={"thesis": "New"}).json()
    assert updated["thesis"] == "New" and updated["revision"] == 2
    assert client.get(path + "/export").status_code == 200


# --- computed evidence rules ---

def item(**kwargs):
    base = computed.observations(overview(metric()), datetime.now(timezone.utc))[0]
    return {**base, **kwargs}


def status(*evidence, **condition_kwargs):
    return evaluate_conditions({"thesis_conditions": [condition(**condition_kwargs)], "evidence": list(evidence)})[0]


def test_computed_needs_formula_period_value_unit_and_past_date():
    assert status(item())["status"] == "breached"  # 12% against a 15% floor
    future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    for change in ({"formula": None}, {"period": None}, {"value": None}, {"unit": None}, {"published_at": None},
                   {"published_at": future}, {"origin": "sourced"}):
        assert status(item(**change))["status"] == "unknown", change


def test_sourced_wins_for_the_same_period():
    result = status(item(), sourced(18))
    assert (result["status"], result["value"], result["evidence"]["id"]) == ("within_threshold", 18, "annual-report")
    assert result["conflicting_evidence"] == []


def test_newer_computed_period_is_used_and_unorderable_one_is_ignored():
    result = status(item(), sourced(18, period="2024-03-31"))
    assert (result["value"], result["previous_value"]) == (12, 18)
    # "FY2024" cannot be ordered against a date, so the sourced reading stands instead of turning unknown.
    assert status(item(), sourced(18, period="FY2024"))["value"] == 18


@pytest.mark.parametrize("change", [{"origin": "computed", "formula": "a / b"}, {"formula": "a / b"}, {"id": "computed:roic:2025-03-31"}])
def test_callers_cannot_submit_computed_evidence(api, change):
    client, _, _ = api
    fake = {**sourced(), **change}
    row = make(client, thesis_conditions=[condition()])
    path = f"{URL}/{row['id']}"
    assert client.post(URL, json={"title": "x", "symbol": "TCS", "evidence": [fake]}).status_code == 422
    assert client.patch(path, json={"evidence": [fake]}).status_code == 422
    assert client.post(path + "/monitor", json={"evidence": [fake]}).status_code == 422


# --- building observations ---

def test_observation_units_status_and_honest_dates():
    now = datetime(2025, 12, 1, tzinfo=timezone.utc)
    items = {i["metric"]: i for i in computed.observations(overview(
        metric("roic", 0.29), metric("interest_cover", 4.5, "multiple", "partial"), metric("altman_z", 2.9, "score"),
        metric("roe", None, status="missing"), metric("accruals_to_assets", 0.1, status="not_applicable"),
        metric("owner_earnings_low", 5e9, "currency")), now)}
    assert {k: (v["value"], v["unit"]) for k, v in items.items()} == {
        "roic": (29, "%"), "interest_cover": (4.5, "x"), "altman_z": (2.9, "score")}
    roic = items["roic"]
    assert roic["origin"] == "computed" and roic["period"] == PERIOD and roic["quote"] == ""
    assert roic["published_at"].startswith("2025-07-29")  # 31 March + 120 days
    assert "estimated" in roic["claim"] and "estimated" in roic["source_title"]
    early = datetime(2025, 5, 1, tzinfo=timezone.utc)
    assert computed.observations(overview(metric()), early)[0]["published_at"].startswith("2025-05-01")


def test_no_observations_without_a_price_snapshot():
    assert computed.observations(overview(metric(), price=None), datetime.now(timezone.utc)) == []


# --- monitoring ---

def test_breach_notifies_once_and_case_stays_frozen(api, provider):
    client, _, Session = api
    path = f"{URL}/{monitored(client, thesis_conditions=[condition('fcf_yield', 5)])['id']}"
    provider.result = overview(metric("fcf_yield", 0.04))
    first = client.post(path + "/monitor").json()
    assert [(c["kind"], c["after"]["status"], c["after"]["value"]) for c in first["changes"]] == [("condition_changed", "breached", 4)]
    # The price moves, still breached: value refreshed, no second alert, no new revision.
    provider.result = overview(metric("fcf_yield", 0.03), price=133.0)
    second = client.post(path + "/monitor").json()
    assert second["changes"] == [] and second["revision"] == first["revision"]
    assert second["dossier"]["condition_status"][0]["value"] == 3
    assert notifications(Session) == 1
    assert second["dossier"]["valuation_case"] == VALUATION_CASE
    provider.result = overview(metric("fcf_yield", 0.06))
    assert client.post(path + "/monitor").json()["changes"][0]["after"]["status"] == "within_threshold"
    assert notifications(Session) == 2


@pytest.mark.parametrize("failure", [RuntimeError("provider down"), {"price": None, "sections": []}, overview(metric(value=0.01), price=None)])
def test_provider_failure_keeps_previous_state(api, provider, failure):
    client, _, Session = api
    path = f"{URL}/{monitored(client)['id']}"
    provider.result = overview(metric(value=0.2))
    before = client.post(path + "/monitor").json()["dossier"]
    count = notifications(Session)
    provider.result = failure
    after = client.post(path + "/monitor").json()
    assert after["changes"] == [] and after["dossier"]["condition_status"] == before["condition_status"]
    assert notifications(Session) == count


def test_first_fetch_failure_is_unknown_not_a_breach(api, provider):
    client, _, Session = api
    path = f"{URL}/{monitored(client)['id']}"
    provider.result = RuntimeError("provider down")
    result = client.post(path + "/monitor").json()
    assert result["dossier"]["condition_status"][0]["status"] == "unknown"
    assert notifications(Session) == 0


def test_only_dossiers_that_opted_in_are_fetched(api, provider):
    client, _, _ = api
    rows = [make(client, thesis_conditions=[condition()], monitoring_enabled=True),
            make(client, thesis_conditions=[condition()], valuation_case=VALUATION_CASE),
            monitored(client, thesis_conditions=[condition(enabled=False)]),
            monitored(client, thesis_conditions=[condition("store_count", 5, "score")])]
    for row in rows:
        assert client.post(f"{URL}/{row['id']}/monitor").json()["dossier"]["condition_status"][0]["status"] == "unknown"
    assert provider.calls == []


def test_changing_symbol_drops_the_old_companys_figures(api, provider):
    client, _, _ = api
    path = f"{URL}/{monitored(client)['id']}"
    client.post(path + "/monitor")
    assert client.patch(path, json={"symbol": "INFY"}).json()["condition_status"][0]["status"] == "unknown"


# --- scheduler ---

def test_scheduler_fetches_on_the_main_loop_and_evaluates_in_a_thread(api, provider, monkeypatch):
    client, _, Session = api
    ids = [monitored(client)["id"], monitored(client)["id"]]
    monkeypatch.setattr(scheduler, "SessionLocal", Session)
    fetched_on, evaluated_on = [], []
    build, check = computed.underwriting.build_overview, scheduler.check_enabled_dossiers

    async def tracked_build(symbol):
        fetched_on.append(asyncio.get_running_loop())
        return await build(symbol)

    def tracked_check(observations):
        evaluated_on.append(threading.current_thread())
        return check(observations)

    cycles = 0

    async def no_wait(_seconds):
        nonlocal cycles
        cycles += 1
        if cycles > 3:
            raise asyncio.CancelledError

    monkeypatch.setattr(computed.underwriting, "build_overview", tracked_build)
    monkeypatch.setattr(scheduler, "check_enabled_dossiers", tracked_check)
    monkeypatch.setattr(scheduler.asyncio, "sleep", no_wait)

    async def main():
        with pytest.raises(asyncio.CancelledError):
            await scheduler._loop()
        return asyncio.get_running_loop()

    loop = asyncio.run(main())
    assert fetched_on == [loop]  # one symbol, two dossiers, three cycles: a single fetch
    assert len(evaluated_on) == 3 and threading.main_thread() not in evaluated_on
    assert [client.get(f"{URL}/{i}/conditions").json()["items"][0]["status"] for i in ids] == ["breached", "breached"]
    assert notifications(Session) == 2  # one per dossier across all cycles


def test_refetch_daily_after_success_and_hourly_after_failure(provider):
    async def age(delta):
        fetched_at, items = computed._recent["TCS"]
        computed._recent["TCS"] = (fetched_at - delta, items)
        return await computed.recent_observations({"TCS"})

    async def run():
        assert (await computed.recent_observations({"TCS"}))["TCS"][0]["value"] == 12
        await age(timedelta(hours=23))
        assert len(provider.calls) == 1
        provider.result = RuntimeError("down")
        assert await age(timedelta(hours=2)) == {"TCS": []}
        assert len(provider.calls) == 2
        await age(timedelta(minutes=30))
        assert len(provider.calls) == 2
        await age(timedelta(minutes=31))
        assert len(provider.calls) == 3

    asyncio.run(run())


@pytest.mark.parametrize("cases", [{"base": {"value_per_share": 110, "projection": [{"year": 1}]}}, ["odd"], None])
def test_agent_reads_the_case_without_yearly_projections(api, monkeypatch, cases):
    from backend.agent.tools import dossier_tools
    client, _, Session = api
    row = make(client, valuation_case={**VALUATION_CASE, "valuation": {"cases": cases}})
    with Session() as db:
        owner = db.get(ResearchDossier, row["id"]).user_id
    monkeypatch.setattr(dossier_tools, "SessionLocal", Session)
    result = asyncio.run(dossier_tools.dossier_tool_specs(owner)[0].handler({"dossier_id": row["id"]}))
    shown = result["data"]["valuation_case"]["valuation"]["cases"]
    assert shown == ({"base": {"value_per_share": 110}} if isinstance(cases, dict) else cases)
