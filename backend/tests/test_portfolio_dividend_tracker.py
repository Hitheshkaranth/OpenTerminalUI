"""The portfolio's dividend tracker lists announced dividends once and never counts income twice.

Holdings are imported through the API; only the event and snapshot providers are faked.
"""
from __future__ import annotations

import time
from datetime import date, timedelta
from itertools import permutations

import pytest

from backend.api.routes import dividends as dividend_routes
from backend.equity.services.corporate_actions import CorporateEvent, EventType, dividend_per_share
from backend.services import portfolio_analytics
from backend.tests.test_portfolio_risk_weights import client, closes  # noqa: F401

EX = date.today() + timedelta(days=20)
YIELD_2 = {"current_price": 1000.0, "div_yield_pct": 2.0}


def _event(value=None, title="Dividend", *, symbol="TCS", source="fmp", ex=EX, kind=EventType.DIVIDEND, description=""):
    return CorporateEvent(
        symbol=symbol, event_type=kind, title=title, description=description,
        event_date=ex, ex_date=ex, value=value, source=source,
    )


@pytest.fixture()
def tracker(client, monkeypatch):  # noqa: F811
    """Tracker for (ticker, quantity) lots, with these events and snapshots per ticker."""

    def _get(lots, events=(), snapshots=None):
        async def _events(symbols, days_ahead=30):
            return [e for e in events if e.symbol in symbols]

        async def _snapshot(ticker):
            return (snapshots or {}).get(ticker, {})

        monkeypatch.setattr(portfolio_analytics.corporate_actions_service, "get_portfolio_events", _events)
        monkeypatch.setattr(portfolio_analytics, "fetch_stock_snapshot_coalesced", _snapshot)
        rows = [{"ticker": t, "quantity": q, "avg_buy_price": 1, "buy_date": "2025-01-02"} for t, q in lots]
        assert client.post("/api/portfolio/import", json={"mode": "replace", "rows": rows}).status_code == 200
        res = client.get("/api/portfolio/analytics/dividends")
        assert res.status_code == 200
        return res.json()

    return _get


def _incomes(result):
    return [row["projected_income"] for row in result["upcoming"]]


@pytest.mark.parametrize("value", ["20.0 per share", "INR 20", "Rs 20.00 per share", "20"])
def test_announced_dividend_is_listed_and_the_year_counts_it_once(tracker, value):
    result = tracker([("TCS", 100)], [_event(value)], {"TCS": YIELD_2})
    assert [(r["symbol"], r["ex_date"], r["dividend_per_share"]) for r in result["upcoming"]] == [("TCS", EX.isoformat(), 20.0)]
    assert _incomes(result) == [2000.0]
    # 100 shares x 1,000 x 2%, which the announced 2,000 is part of.
    assert result["annual_income_projection"] == pytest.approx(2000)


@pytest.mark.parametrize("snapshot", [{}, {"current_price": 1000.0, "div_yield_pct": None}, {"div_yield_pct": 2.0}])
def test_without_a_yield_the_year_is_what_was_announced(tracker, snapshot):
    events = [_event("20 per share"), _event("5 per share", ex=EX + timedelta(days=90))]
    result = tracker([("TCS", 100)], events, {"TCS": snapshot})
    assert _incomes(result) == [2000.0, 500.0]
    assert result["annual_income_projection"] == pytest.approx(2500)


def test_one_dividend_from_several_sources_is_one_row(tracker):
    events = [
        _event(title="Dividend Ex-Date", source="yahoo"),
        _event("INR 20", "Final Dividend", source="nse"),
        _event("20.0 per share"),
    ]
    result = tracker([("TCS", 100)], events)
    assert _incomes(result) == [2000.0]
    assert result["annual_income_projection"] == pytest.approx(2000)


def test_two_dividends_on_one_day_from_one_source_both_count(tracker):
    events = [_event("INR 20", "Final Dividend", source="nse"), _event("INR 5", "Special Dividend", source="nse")]
    assert _incomes(tracker([("TCS", 100)], events)) == [2000.0, 500.0]


def test_a_source_that_misses_a_dividend_does_not_hide_it(tracker):
    events = [_event("INR 20", "Final Dividend", source="nse"), _event("20 per share"), _event("5 per share")]
    assert _incomes(tracker([("TCS", 100)], events)) == [2000.0, 500.0]


def test_a_source_that_repeats_a_dividend_is_not_the_fuller_one(tracker):
    events = [_event("20 per share"), _event("INR 20", source="nse"), _event("INR 20", "Final Dividend", source="nse")]
    assert _incomes(tracker([("TCS", 100)], events)) == [2000.0]


def test_a_repeat_from_the_fuller_source_counts_once(tracker):
    events = [
        _event("20 per share"),
        _event("INR 20", source="nse"),
        _event("INR 20", "Final Dividend", source="nse"),
        _event("INR 5", "Special Dividend", source="nse"),
    ]
    result = tracker([("TCS", 100)], events)
    assert sorted(_incomes(result)) == [500.0, 2000.0]
    assert result["annual_income_projection"] == pytest.approx(2500)


def test_two_kinds_of_dividend_at_one_amount_both_count(tracker):
    events = [_event("INR 5", source="nse"), _event("INR 5", "Final Dividend", source="nse"), _event("INR 5", "Special Dividend", source="nse")]
    assert _incomes(tracker([("TCS", 100)], events)) == [500.0, 500.0]


def test_kinds_named_only_in_the_description_both_count(tracker):
    events = [
        _event("INR 5", "Dividend Notice", source="nse", description="Final Dividend"),
        _event("INR 5", "Dividend Declaration", source="nse", description="Special Dividend"),
        _event("INR 5", "Dividend", source="nse", description="Special Dividend"),
    ]
    assert _incomes(tracker([("TCS", 100)], events)) == [500.0, 500.0]


@pytest.mark.parametrize("special", [
    "Special Dividend, subject to final approval",
    "Dividend: final approval pending. Special Dividend",
    "Special Dividend in the interim period",
    "SPECIAL CASH DIVIDEND",
    "Special one-time dividend",
    "Dividend - Special",
    "Dividend (Special)",
    "Dividend - Special Rs 5 per share",
    "Dividend - Special Rs.5",
    "Dividend: Special of INR 5",
    "Dividend - special per share Rs 5",
])
def test_a_kind_counts_only_beside_the_word_dividend(tracker, special):
    events = [_event("INR 5", "Final Dividend", source="nse"), _event("INR 5", "Dividend", source="nse", description=special)]
    assert _incomes(tracker([("TCS", 100)], events)) == [500.0, 500.0]


@pytest.mark.parametrize("both", ["Final & Special Dividend", "Final and Special Dividend", "Final Dividend 2026 and Special Dividend"])
def test_one_dividend_of_two_kinds_is_a_repeat_of_either(tracker, both):
    for kind in ("Final Dividend", "Special Dividend"):
        events = [_event("INR 5", both, source="nse"), _event("INR 5", kind, source="nse")]
        assert _incomes(tracker([("TCS", 100)], events)) == [500.0]


@pytest.mark.parametrize("titles", permutations(["Final Dividend", "Special Dividend", "Final & Special Dividend", "Dividend"]))
def test_the_order_of_the_reports_does_not_matter(tracker, titles):
    # Another source that lists one dividend must not win over the two of this one either.
    events = [_event("INR 5", source="fmp")] + [_event("INR 5", title, source="nse") for title in titles]
    result = tracker([("TCS", 100)], events)
    assert _incomes(result) == [500.0, 500.0]
    assert result["annual_income_projection"] == pytest.approx(1000)


@pytest.mark.parametrize("notice", ["Dividend: final approval pending", "Dividend: final rs approval", "Dividend: final notice of Rs 5"])
def test_a_word_after_dividend_without_an_amount_is_no_kind(tracker, notice):
    events = [_event("INR 5", "Special Dividend", source="nse"), _event("INR 5", notice, source="nse")]
    assert _incomes(tracker([("TCS", 100)], events)) == [500.0]


def test_unknown_amount_is_not_zero(tracker):
    result = tracker([("TCS", 100)], [_event(title="Dividend Ex-Date", source="yahoo")])
    assert [(r["dividend_per_share"], r["projected_income"]) for r in result["upcoming"]] == [(None, None)]
    assert result["annual_income_projection"] == 0


def test_lots_of_one_share_add_up(tracker):
    result = tracker([("TCS", 100), ("TCS", 50)], [_event("INR 20")])
    assert [r["position_qty"] for r in result["upcoming"]] == [150]
    assert _incomes(result) == [3000.0]
    assert tracker([("TCS", 100), ("TCS", 50)], (), {"TCS": YIELD_2})["annual_income_projection"] == pytest.approx(3000)


def test_other_events_are_left_out(tracker):
    assert tracker([("TCS", 100)], [_event("1:1", "Bonus", kind=EventType.BONUS)])["upcoming"] == []


def test_portfolio_income_fills_the_month_of_the_dividend(client, tracker, monkeypatch):  # noqa: F811
    tracker([("TCS", 100)], [_event("20.0 per share")], {"TCS": YIELD_2})
    client.app.include_router(dividend_routes.router, prefix="/api")
    body = client.get("/api/dividends/portfolio-income").json()
    assert {m["month"]: m["amount"] for m in body["monthly_breakdown"] if m["amount"]} == {EX.strftime("%b"): 2000.0}
    assert body["annual_income"] == 2000.0


@pytest.mark.parametrize(
    ("event", "amount"),
    [
        (_event("Rs 1,250.50 per share"), 1250.5),
        (_event("Rs.5.50 Per Equity Share"), 5.5),
        (_event("₹12"), 12),
        (_event("1,250"), 1250),
        (_event(title="Interim Dividend - Rs 7 Per Share"), 7),
        (_event(description="Dividend of 3.25 per share"), 3.25),
        (_event("Face Value Rs 10, dividend Rs 5"), 5),
        (_event("Rs 10 face value, dividend Rs 5"), 5),
        (_event("Dividend Rs 5 face value Rs 10"), 5),
        (_event("Face value of each share Rs 10, dividend Rs 5"), 5),
        (_event("Rs5.50"), 5.5),
        (_event("INR20"), 20),
        (_event("1e-05 per share"), 0.00001),
        (_event("1e-05"), 0.00001),
        (_event(title="Final Dividend 2026"), None),
        (_event("250%"), None),
        (_event(), None),
    ],
)
def test_amount_in_the_filing_text(event, amount):
    assert dividend_per_share(event) == amount


@pytest.mark.parametrize("text", ["Dividend announcement {} details pending", "Dividend 5{} details pending"])
def test_a_long_run_of_spaces_is_read_quickly(text):
    start = time.process_time()
    assert dividend_per_share(_event(description=text.format(" " * 80_000))) is None
    assert time.process_time() - start < 1
