"""GET /portfolios/{id}/analytics, the figures on the Portfolio page's manager.

Portfolios are filled through the API; only quotes, closes and today's date are faked.
Expected figures are worked out by hand in the comments.
"""
from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace

import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.api.deps import get_db
from backend.api.routes import portfolios as routes
from backend.auth.deps import get_current_user
from backend.models import PortfolioORM, PortfolioTransactionORM, User
from backend.shared.db import Base

TODAY = "2026-06-15"


class _Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 6, 15, 12, tzinfo=tz)


class _Api:
    """The calls the screen makes, plus a way to backdate a portfolio."""

    def __init__(self, client, factory, quotes, closes, login):
        self.client, self.factory, self.quotes, self.closes, self.login = client, factory, quotes, closes, login

    def create(self, created=TODAY, **fields) -> str:
        res = self.client.post("/api/portfolios", json={"name": "Core", "benchmark_symbol": "NIFTY50", "starting_cash": 100_000, **fields})
        assert res.status_code == 200
        with self.factory() as db:
            db.get(PortfolioORM, res.json()["id"]).created_at = datetime.fromisoformat(f"{created}T09:00:00+00:00")
            db.commit()
        return res.json()["id"]

    def hold(self, pid, symbol, shares, cost, date=TODAY, lot="a"):
        body = {"symbol": symbol, "shares": shares, "cost_basis_per_share": cost, "purchase_date": date, "lot_id": lot}
        assert self.client.post(f"/api/portfolios/{pid}/holdings", json=body).status_code == 200

    def trade(self, pid, kind, symbol, shares, price, date=TODAY, fees=0, lot="a"):
        body = {"symbol": symbol, "type": kind, "shares": shares, "price": price, "date": date, "fees": fees, "lot_id": lot}
        assert self.client.post(f"/api/portfolios/{pid}/transactions", json=body).status_code == 200

    def analytics(self, pid) -> dict:
        res = self.client.get(f"/api/portfolios/{pid}/analytics")
        assert res.status_code == 200
        return res.json()


@pytest.fixture()
def api(monkeypatch):
    quotes: dict[str, dict] = {}
    closes: dict[str, list[float]] = {}

    async def _snapshot(symbol):
        return quotes.get(symbol, {})

    async def _close_series(symbol, range_str="5y", interval="1d"):
        values = closes.get(symbol, [])
        return pd.Series(values, index=pd.date_range("2026-01-05", periods=len(values), tz="UTC"), dtype="float64")

    monkeypatch.setattr(routes, "fetch_stock_snapshot_coalesced", _snapshot)
    monkeypatch.setattr(routes.portfolio_analytics_service, "_close_series", _close_series)
    monkeypatch.setattr(routes, "datetime", _Clock)

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    with factory() as db:
        db.add_all(User(id=u, email=f"{u}@example.com", hashed_password="x") for u in ("user-a", "user-b"))
        db.commit()

    def _db():
        with factory() as db:
            yield db

    login = SimpleNamespace(id="user-a", role="trader")
    app = FastAPI()
    app.include_router(routes.router, prefix="/api")
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: login
    yield _Api(TestClient(app), factory, quotes, closes, login)
    engine.dispose()


def test_portfolio_without_holdings_shows_zeros(api):
    pid = api.create()
    assert api.analytics(pid) == {
        "portfolio_id": pid,
        "total_value": 0.0,
        "total_cost": 0.0,
        "unrealized_pnl": 0.0,
        "unrealized_pnl_pct": 0.0,
        "realized_pnl": 0.0,
        "day_change": 0.0,
        "day_change_pct": 0.0,
        "allocation_by_sector": [],
        "allocation_by_market": [],
        "top_gainers": [],
        "top_losers": [],
        "dividend_income_ytd": 0.0,
        "annualized_return": 0.0,
        "sharpe_ratio": 0.0,
        "max_drawdown": 0.0,
    }


def test_first_holding_on_the_first_day(api):
    # 10 shares bought at 100, now 110 after closing at 100: 100 earned on 100,000 of cash.
    api.quotes["AAPL"] = {"current_price": 110, "change_pct": 10, "sector": "Technology", "exchange": "NASDAQ"}
    pid = api.create()
    api.hold(pid, "AAPL", 10, 100)
    got = api.analytics(pid)
    assert got["total_value"] == pytest.approx(1_100)
    assert got["total_cost"] == pytest.approx(1_000)
    assert got["unrealized_pnl"] == pytest.approx(100)
    assert got["unrealized_pnl_pct"] == pytest.approx(10)
    assert got["day_change"] == pytest.approx(100)
    assert got["day_change_pct"] == pytest.approx(10)
    assert got["annualized_return"] == pytest.approx(0.1)
    assert got["realized_pnl"] == 0
    assert got["allocation_by_sector"] == [{"name": "Technology", "value": pytest.approx(1_100)}]


def test_lots_and_day_change_add_up(api):
    # A: 10 at 100 and 10 at 140, now 150 (was 120, +25%): value 3,000, cost 2,400, day 600.
    # B: 5 at 200, now 80 (was 100, -20%): value 400, cost 1,000, day -100.
    api.quotes["A"] = {"current_price": 150, "change_pct": 25, "sector": "Energy"}
    api.quotes["B"] = {"current_price": 80, "change_pct": -20, "sector": "Banks"}
    pid = api.create()
    api.hold(pid, "A", 10, 100, lot="1")
    api.hold(pid, "A", 10, 140, lot="2")
    api.hold(pid, "B", 5, 200)
    got = api.analytics(pid)
    assert (got["total_value"], got["total_cost"], got["unrealized_pnl"]) == pytest.approx((3_400, 3_400, 0))
    assert got["day_change"] == pytest.approx(500)
    assert got["day_change_pct"] == pytest.approx(500 / 2_900 * 100)
    assert got["allocation_by_sector"] == [{"name": "Energy", "value": pytest.approx(3_000)}, {"name": "Banks", "value": pytest.approx(400)}]


# 100,000 grows to 146,410 in 1,461 days (four years): 1.1 ** 4 = 1.4641.
@pytest.mark.parametrize("bought", ["2022-06-15", "20220615T0000Z", "2022-06-15T09:15"])
def test_return_is_annualized_from_the_first_purchase(api, bought):
    api.quotes["A"] = {"current_price": 1_464.1}
    pid = api.create()
    api.hold(pid, "A", 100, 1_000, date=bought)
    assert api.analytics(pid)["annualized_return"] == pytest.approx(10)


def test_return_is_annualized_from_creation_when_that_is_earlier(api):
    api.quotes["A"] = {"current_price": 1_464.1}
    pid = api.create(created="2022-06-15")
    api.hold(pid, "A", 100, 1_000, date="not a date")
    assert api.analytics(pid)["annualized_return"] == pytest.approx(10)


def test_return_under_a_year_is_not_annualized(api):
    # 20% in half a year stays 20%, it is not turned into 44%.
    api.quotes["A"] = {"current_price": 120}
    pid = api.create(created="2025-12-15")
    api.hold(pid, "A", 1_000, 100, date="2025-12-15")
    assert api.analytics(pid)["annualized_return"] == pytest.approx(20)


@pytest.mark.parametrize("starting_cash", [0, 1_000])
def test_purchases_beyond_the_cash_count_as_money_added(api, starting_cash):
    # 10,000 put in, 11,000 now.
    api.quotes["A"] = {"current_price": 110}
    pid = api.create(starting_cash=starting_cash)
    api.hold(pid, "A", 100, 100)
    assert api.analytics(pid)["annualized_return"] == pytest.approx(10)


def test_holding_without_a_price_is_left_out_of_value_and_profit(api):
    api.quotes["A"] = {"current_price": 110, "sector": "Energy"}
    api.quotes["ZERO"] = {"current_price": 0, "sector": "Banks"}
    pid = api.create()
    api.hold(pid, "A", 10, 100)
    api.hold(pid, "GONE", 50, 100)
    api.hold(pid, "ZERO", 50, 100)
    got = api.analytics(pid)
    assert got["total_value"] == pytest.approx(1_100)
    assert got["total_cost"] == pytest.approx(11_000)
    assert (got["unrealized_pnl"], got["unrealized_pnl_pct"]) == pytest.approx((100, 10))
    assert got["annualized_return"] == pytest.approx(0.1)
    assert [row["name"] for row in got["allocation_by_sector"]] == ["Energy"]
    assert [row["symbol"] for row in got["top_losers"]] == ["A"]


def test_free_shares_have_no_cost(api):
    # Ten bonus shares at 0, now 50. The percentage has no base and stays 0.
    api.quotes["A"] = {"current_price": 50}
    pid = api.create()
    api.trade(pid, "buy", "A", 10, 0)
    got = api.analytics(pid)
    assert (got["total_cost"], got["unrealized_pnl"], got["unrealized_pnl_pct"]) == pytest.approx((0, 500, 0))
    assert got["annualized_return"] == pytest.approx(0.5)


def test_sale_counts_its_profit_not_its_proceeds(api):
    # 10 at 100 and 10 more at 120 average 110. 5 sold at 130 with a fee of 2: 650 - 550 - 2 = 98.
    # 15 left at 140: 2,100 - 1,650 = 450. After the buying fee of 10: 538 on 100,000.
    api.quotes["A"] = {"current_price": 140}
    pid = api.create()
    api.trade(pid, "buy", "A", 10, 100, fees=10)
    api.trade(pid, "buy", "A", 10, 120)
    api.trade(pid, "sell", "A", 5, 130, fees=2)
    got = api.analytics(pid)
    assert got["realized_pnl"] == pytest.approx(98)
    assert got["unrealized_pnl"] == pytest.approx(450)
    assert got["annualized_return"] == pytest.approx(0.538)


def test_position_sold_completely_keeps_its_profit(api):
    # The holding is gone, 10 x (130 - 100) = 300 stays. Without starting cash, 1,000 was put in.
    pid = api.create(starting_cash=0)
    api.trade(pid, "buy", "A", 10, 100, date="2026-06-01")
    api.trade(pid, "sell", "A", 10, 130, date="2026-06-10")
    got = api.analytics(pid)
    assert (got["total_value"], got["realized_pnl"]) == pytest.approx((0, 300))
    assert got["annualized_return"] == pytest.approx(30)


def test_dividends_of_earlier_years_are_not_year_to_date(api):
    api.quotes["A"] = {"current_price": 100}
    pid = api.create()
    api.hold(pid, "A", 10, 100, date="2025-01-02")
    api.trade(pid, "dividend", "A", 0, 40, date="2025-12-31")
    api.trade(pid, "dividend", "A", 0, 25, date="2026-01-01", fees=5)
    got = api.analytics(pid)
    assert got["dividend_income_ytd"] == pytest.approx(25)
    assert got["realized_pnl"] == pytest.approx(60)


def test_dividends_dated_after_today_are_not_year_to_date(api):
    pid = api.create()
    api.hold(pid, "A", 10, 100)
    api.trade(pid, "dividend", "A", 0, 25, date=TODAY)
    api.trade(pid, "dividend", "A", 0, 40, date="2026-06-16")

    assert api.analytics(pid)["dividend_income_ytd"] == pytest.approx(25)


@pytest.mark.parametrize("first,sale,second", [
    ("2026-06-15T09:00", "2026-06-15T10:00", "2026-06-15T11:00"),
    ("20260615T0900Z", "20260615T1500+05", "20260615T1100Z"),    # 15:00 at +05 is 10:00 UTC; the column holds 16 characters
    ("2026-06-15T09:00", "20260615T1000Z", "2026-06-15T11:00"),  # with and without an offset
])
@pytest.mark.parametrize("entered", ["in order", "sale last"])
def test_cash_flows_follow_the_time_of_the_trades(api, first, sale, second, entered):
    """Buy 10 at 100, sell them at 110, buy 10 at 100: 1,000 was put in, 100 was made."""
    api.quotes["A"] = {"current_price": 100.0}
    pid = api.create(starting_cash=0)
    trades = [("buy", 100, first), ("sell", 110, sale), ("buy", 100, second)]
    if entered == "sale last":
        trades = [trades[0], trades[2], trades[1]]
    for kind, price, time in trades:
        api.trade(pid, kind, "A", 10, price, date=time)

    got = api.analytics(pid)

    assert got["realized_pnl"] == pytest.approx(100)
    assert got["annualized_return"] == pytest.approx(10)


def test_trade_with_an_unreadable_date_is_ordered_by_its_entry(api):
    """Bought at 09:00, sold at 10:00, looked at from 12:00 on: the return doesn't depend on when it is looked at."""
    api.quotes["A"] = {"current_price": 110.0}
    pid = api.create(starting_cash=0)
    api.trade(pid, "buy", "A", 10, 100, date="invalid")
    with api.factory() as db:
        db.query(PortfolioTransactionORM).one().created_at = datetime(2026, 6, 15, 9, tzinfo=timezone.utc)
        db.commit()
    api.trade(pid, "sell", "A", 10, 110, date="2026-06-15T10:00")

    assert api.analytics(pid)["annualized_return"] == pytest.approx(10)


def test_drawdown_is_a_percentage_like_the_other_figures(api):
    # From 110 down to 99 is -10%. The daily returns are +10%, -10% and +10%: mean 1/30,
    # deviation 0.2 / sqrt(3), so Sharpe = (1/30 - 0.06/252) / 0.1154701 * sqrt(252).
    api.quotes["A"] = {"current_price": 108.9}
    api.closes["A"] = [100, 110, 99, 108.9]
    pid = api.create()
    api.hold(pid, "A", 10, 100)
    got = api.analytics(pid)
    assert got["max_drawdown"] == pytest.approx(-10)
    assert got["sharpe_ratio"] == pytest.approx(4.5498430)


def test_portfolio_of_another_user_is_not_found(api):
    pid = api.create()
    api.login.id = "user-b"
    assert api.client.get(f"/api/portfolios/{pid}/analytics").status_code == 404
