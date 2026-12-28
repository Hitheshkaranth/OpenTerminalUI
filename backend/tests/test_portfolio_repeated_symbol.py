"""A symbol can be added to a portfolio several times in a row, as "Import CSV" does."""
from __future__ import annotations

from backend.tests.test_named_portfolio_analytics import api  # noqa: F401


def _holdings(api, pid):  # noqa: F811
    items = api.client.get(f"/api/portfolios/{pid}/holdings").json()["items"]
    return sorted((h["symbol"], h["shares"], h["cost_basis_per_share"]) for h in items)


def _buys(api, pid):  # noqa: F811
    items = api.client.get(f"/api/portfolios/{pid}/transactions").json()["items"]
    return sorted((t["symbol"], t["shares"], t["price"]) for t in items if t["type"] == "buy")


def test_csv_rows_of_one_symbol_become_separate_holdings(api):  # noqa: F811
    # The fixture's clock stands still, so all rows arrive in the same second.
    pid = api.create()
    rows = [("AAPL", 10, 100), ("AAPL", 5, 130), ("MSFT", 2, 400)]
    for symbol, shares, cost in rows:
        api.hold(pid, symbol, shares, cost, lot="")
    assert _holdings(api, pid) == rows[1::-1] + rows[2:]
    assert _buys(api, pid) == rows[1::-1] + rows[2:]


def test_two_buys_without_a_lot_keep_their_own_price(api):  # noqa: F811
    pid = api.create()
    api.trade(pid, "buy", "AAPL", 10, 100, lot="")
    api.trade(pid, "buy", "AAPL", 5, 130, lot="")
    assert _holdings(api, pid) == [("AAPL", 5, 130), ("AAPL", 10, 100)]


def test_buys_into_a_named_lot_are_still_averaged(api):  # noqa: F811
    pid = api.create()
    api.trade(pid, "buy", "AAPL", 10, 100, lot="a")
    api.trade(pid, "buy", "AAPL", 5, 130, lot="a")
    assert _holdings(api, pid) == [("AAPL", 15, 110)]
