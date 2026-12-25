"""Deliver live market events to enabled plugins.

The market data hub calls these listeners for every tick and every closed bar. Each plugin
callback runs with a timeout and its own error handling, so a slow or failing plugin can
neither stall the hub nor stop other plugins.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from backend.plugins.loader import PluginLoader, plugin_loader

logger = logging.getLogger(__name__)

HOOK_TIMEOUT_SECONDS = 2.0


class PluginDispatcher:
    def __init__(self, loader: PluginLoader | None = None, timeout: float = HOOK_TIMEOUT_SECONDS) -> None:
        self.loader = loader or plugin_loader
        self.timeout = timeout
        self._hub = None
        self.failures: dict[str, int] = {}

    def start(self, hub) -> None:
        if self._hub is not None:
            return
        self._hub = hub
        hub.register_tick_listener(self.on_tick)
        hub.register_bar_listener(self.on_bar_close)

    def stop(self) -> None:
        if self._hub is None:
            return
        self._hub.unregister_tick_listener(self.on_tick)
        self._hub.unregister_bar_listener(self.on_bar_close)
        self._hub = None

    async def shutdown(self) -> None:
        """Stop delivering events and give enabled plugins their on_shutdown call."""
        self.stop()
        for plugin_id, _instance in self.loader.enabled_instances():
            try:
                await asyncio.wait_for(self.loader.disable(plugin_id), timeout=self.timeout)
            except Exception:  # noqa: BLE001
                logger.exception("Plugin %s shutdown failed", plugin_id)

    async def on_tick(self, tick: dict[str, Any]) -> None:
        symbol = str(tick.get("symbol") or "").strip().upper()
        if not symbol:
            return
        await self._fan_out("on_tick", symbol, dict(tick))

    async def on_bar_close(self, symbol: str, interval: str, candle: dict[str, Any]) -> None:
        bar = {**candle, "interval": interval}
        await self._fan_out("on_bar_close", str(symbol).strip().upper(), bar)

    async def _fan_out(self, hook: str, symbol: str, payload: dict[str, Any]) -> None:
        targets = self.loader.enabled_instances()
        if not targets:
            return
        await asyncio.gather(*(self._call(pid, inst, hook, symbol, payload) for pid, inst in targets))

    async def _call(self, plugin_id: str, instance, hook: str, symbol: str, payload: dict[str, Any]) -> None:
        try:
            result = getattr(instance, hook)(symbol, payload)
            if asyncio.iscoroutine(result):
                await asyncio.wait_for(result, timeout=self.timeout)
        except asyncio.TimeoutError:
            self.failures[plugin_id] = self.failures.get(plugin_id, 0) + 1
            logger.warning("Plugin %s %s timed out after %.1fs", plugin_id, hook, self.timeout)
        except Exception:  # noqa: BLE001
            self.failures[plugin_id] = self.failures.get(plugin_id, 0) + 1
            logger.exception("Plugin %s %s failed", plugin_id, hook)


plugin_dispatcher = PluginDispatcher()
