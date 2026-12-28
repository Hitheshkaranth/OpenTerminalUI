"""The benchmark overlay shows gains, not purchases.

Holdings are imported through the API and only the price provider is faked. Prices are one
close per day from 2025-01-02; expected figures are worked out by hand from them.
"""
from __future__ import annotations

import pytest

from backend.tests.test_portfolio_risk_weights import CALM, INDEX, WILD, client, closes  # noqa: F401

FIRST, FOURTH = "2025-01-02", "2025-01-05"
# CALM alone until the fourth close (100 -> 102), then 100 CALM and 10 WILD together:
# 10,200 + 53,000 = 63,200 at the fourth close, 61,500 62,350 59,850 61,450 after it.
BOUGHT_LATER = [1, 1.01, 1.005, 1.02, *(1.02 * total / 63_200 for total in (61_500, 62_350, 59_850, 61_450))]


def _overlay(client, *lots, benchmark="S&P500"):  # noqa: F811
    """Overlay after importing these (ticker, quantity, buy date) lots in place of the user's holdings."""
    rows = [{"ticker": t, "quantity": q, "avg_buy_price": 1, "buy_date": d} for t, q, d in lots]
    assert client.post("/api/portfolio/import", json={"mode": "replace", "rows": rows}).status_code == 200
    res = client.get("/api/portfolio/analytics/benchmark-overlay", params={"benchmark": benchmark})
    assert res.status_code == 200
    return res.json()


def _line(overlay, name="portfolio"):
    return [row[name] for row in overlay["equity_curve"]]


def test_buying_more_is_not_a_gain(client, closes):  # noqa: F811
    closes.update({"FLAT": [10] * 8, "STILL": [50] * 8, "^GSPC": [20_000] * 8})
    overlay = _overlay(client, ("FLAT", 100, FIRST), ("STILL", 20, FOURTH))
    assert _line(overlay) == pytest.approx([1] * 8)
    assert overlay["alpha"] == pytest.approx(0)
    assert overlay["tracking_error"] == pytest.approx(0)


def test_later_purchase_counts_from_its_first_day(client):  # noqa: F811
    overlay = _overlay(client, ("CALM", 100, FIRST), ("WILD", 10, FOURTH))
    assert _line(overlay) == pytest.approx(BOUGHT_LATER)
    assert _line(overlay, "benchmark") == pytest.approx([c / INDEX[0] for c in INDEX])
    # Mean and spread of the seven daily differences to the index, for 252 days.
    assert overlay["alpha"] == pytest.approx(-1.0012116921)
    assert overlay["tracking_error"] == pytest.approx(0.1408057192)


def test_second_lot_of_a_share_keeps_the_first(client):  # noqa: F811
    # One share, so the line is its price, whenever the lots were bought.
    overlay = _overlay(client, ("CALM", 100, FIRST), ("CALM", 300, FOURTH))
    assert _line(overlay) == pytest.approx([c / CALM[0] for c in CALM])


def test_prices_that_start_late_join_without_a_jump(client, closes):  # noqa: F811
    closes["WILD"] = [None, None, None, *WILD[3:]]
    overlay = _overlay(client, ("CALM", 100, FIRST), ("WILD", 10, FIRST))
    assert _line(overlay) == pytest.approx(BOUGHT_LATER)


def test_all_bought_on_one_day_is_the_total_value(client):  # noqa: F811
    totals = [60_000, 61_600, 60_800, 63_200, 61_500, 62_350, 59_850, 61_450]
    overlay = _overlay(client, ("CALM", 100, FIRST), ("WILD", 10, FIRST))
    assert _line(overlay) == pytest.approx([t / 60_000 for t in totals])


def test_line_starts_at_the_first_purchase(client):  # noqa: F811
    overlay = _overlay(client, ("WILD", 10, FOURTH), ("NOPRICE", 5, FIRST))
    assert overlay["equity_curve"][0] == {"date": FOURTH, "portfolio": 1.0, "benchmark": 1.0}
    assert _line(overlay) == pytest.approx([c / WILD[3] for c in WILD[3:]])


@pytest.mark.parametrize("missing", [None, 0])
def test_missing_bar_keeps_the_last_close(client, closes, missing):  # noqa: F811
    # No usable WILD close on day five: 10,100 + 53,000 that day.
    closes["WILD"] = [*WILD[:4], missing, *WILD[5:]]
    totals = [60_000, 61_600, 60_800, 63_200, 63_100, 62_350, 59_850, 61_450]
    overlay = _overlay(client, ("CALM", 100, FIRST), ("WILD", 10, FIRST))
    assert _line(overlay) == pytest.approx([t / 60_000 for t in totals])


def test_single_return_has_zero_tracking_error(client, closes):  # noqa: F811
    closes["CALM"] = [100, 101]
    overlay = _overlay(client, ("CALM", 1, FIRST))
    assert _line(overlay) == pytest.approx([1, 1.01])
    assert overlay["alpha"] == pytest.approx((0.01 - 0.02) * 252)
    assert overlay["tracking_error"] == 0


def test_nonpositive_benchmark_closes_are_missing(client, closes):  # noqa: F811
    closes["^GSPC"] = [0, 100, -1, 105]
    closes["CALM"] = [100] * 4
    overlay = _overlay(client, ("CALM", 1, FIRST))
    assert _line(overlay, "benchmark") == pytest.approx([1, 1, 1, 1.05])


@pytest.mark.parametrize("lots", [(), (("NOPRICE", 5, FIRST),), (("CALM", 5, "2025-02-01"),)])
def test_nothing_to_draw(client, lots):  # noqa: F811
    assert _overlay(client, *lots) == {"equity_curve": [], "alpha": 0.0, "tracking_error": 0.0, "benchmark": "S&P500"}
