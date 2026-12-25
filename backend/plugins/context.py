from __future__ import annotations

import logging
from typing import Any

from backend.api.deps import fetch_stock_snapshot_coalesced, get_unified_fetcher
from backend.db.models import Holding

logger = logging.getLogger(__name__)


class PluginContextImpl:
    def __init__(
        self,
        db_factory,
        permissions: set[str],
        user_id: Any = None,
        plugin_name: str = "plugin",
    ) -> None:
        self.permissions = permissions
        self._db_factory = db_factory
        # The admin who enabled the plugin: owner of the alerts it creates and of the holdings
        # read_portfolio exposes. None when enabled without a user (then both are unavailable).
        self.user_id = user_id
        self.plugin_name = plugin_name

    def _check(self, perm: str) -> None:
        if perm not in self.permissions:
            raise PermissionError(f"Plugin permission denied: {perm}")

    async def get_quote(self, symbol: str) -> dict[str, Any]:
        self._check("read_quotes")
        return await fetch_stock_snapshot_coalesced(symbol)

    async def get_history(self, symbol: str, range_str: str = "6mo", interval: str = "1d") -> dict[str, Any]:
        self._check("read_quotes")
        fetcher = await get_unified_fetcher()
        return await fetcher.fetch_history(symbol, range_str=range_str, interval=interval)

    async def create_alert(self, symbol: str, condition: str, value: float, note: str = "") -> dict[str, Any]:
        """Create a real price alert ("above"/"below" value) owned by the user who enabled the plugin."""
        self._check("create_alerts")
        if not self.user_id:
            raise PermissionError("Plugin has no owner: enable it as a signed-in admin to create alerts")
        from types import SimpleNamespace

        from fastapi import HTTPException

        from backend.alerts.routes import AlertCreate
        from backend.alerts.routes import create_alert as create_alert_route

        payload = AlertCreate(
            ticker=symbol,
            condition=condition,
            threshold=float(value),
            note=(note or f"Created by plugin {self.plugin_name}")[:500],
        )
        db = self._db_factory()
        try:
            result = create_alert_route(payload, db=db, current_user=SimpleNamespace(id=self.user_id))
        except HTTPException as exc:
            raise ValueError(f"Alert rejected: {exc.detail}") from exc
        finally:
            db.close()
        return result["alert"]

    async def read_portfolio(self) -> dict[str, Any]:
        self._check("read_portfolio")
        if not self.user_id:
            return {"items": []}
        db = self._db_factory()
        try:
            rows = db.query(Holding).filter(Holding.user_id == self.user_id).all()
            return {
                "items": [
                    {
                        "id": x.id,
                        "ticker": x.ticker,
                        "quantity": x.quantity,
                        "avg_buy_price": x.avg_buy_price,
                        "buy_date": x.buy_date,
                    }
                    for x in rows
                ]
            }
        finally:
            db.close()

    def log(self, message: str) -> None:
        logger.info("[plugin %s] %s", self.plugin_name, message)
