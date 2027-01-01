from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from backend.core import unified_fetcher


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "primary, fallback, expected",
    [(0.0, 3.5, 0.0), (0.0, None, 0.0), (-1.5, 3.5, -1.5), (None, 2.5, 2.5), (None, None, None)],
)
async def test_snapshot_change_pct_falls_back_only_when_missing(monkeypatch, primary, fallback, expected):
    market = SimpleNamespace(
        country_code="IN", exchange="NSE", currency="INR", flag_emoji="",
        has_futures=False, has_options=False, market_status="CLOSED",
    )
    monkeypatch.setattr(
        unified_fetcher,
        "market_classifier",
        SimpleNamespace(classify=AsyncMock(return_value=market), yfinance_symbol=AsyncMock(return_value="TEST.NS")),
    )
    fetcher = unified_fetcher.UnifiedFetcher(
        kite=AsyncMock(),
        nse=SimpleNamespace(
            get_quote_equity=AsyncMock(return_value={"priceInfo": {"pChange": fallback}}),
            get_trade_info=AsyncMock(return_value={}),
        ),
        yahoo=SimpleNamespace(get_quote_summary=AsyncMock(return_value={}), get_quotes=AsyncMock(return_value=[])),
        fmp=SimpleNamespace(get_quote=AsyncMock(return_value={})),
        finnhub=SimpleNamespace(get_company_profile=AsyncMock(return_value={})),
    )

    monkeypatch.setattr(fetcher, "fetch_quote", AsyncMock(return_value={"last_price": 100, "change_pct": primary}))
    snapshot = await fetcher.fetch_stock_snapshot("TEST")

    assert snapshot["change_pct"] == expected
