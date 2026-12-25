"""The plugin runtime: discovery keeps running plugins, bad manifests are reported, live ticks and
closed bars reach enabled plugins, and create_alert stores a real alert for the enabling admin."""

from __future__ import annotations

import asyncio
import textwrap
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.models import AlertORM, User
from backend.plugins.context import PluginContextImpl
from backend.plugins.dispatcher import PluginDispatcher
from backend.plugins.loader import PluginLoader
from backend.shared.db import Base

PLUGIN_CODE = textwrap.dedent(
    """
    import asyncio
    from backend.plugins.base import Plugin

    class PluginImpl(Plugin):
        name = "{name}"
        version = "1.0.0"

        async def on_init(self, context):
            self.ticks, self.bars, self.shutdowns = [], [], 0

        async def on_tick(self, symbol, tick):
            if {mode!r} == "boom":
                raise RuntimeError("boom")
            if {mode!r} == "slow":
                await asyncio.sleep(5)
            self.ticks.append((symbol, tick["ltp"]))

        async def on_bar_close(self, symbol, bar):
            self.bars.append((symbol, bar["interval"], bar["v"]))

        async def on_shutdown(self):
            self.shutdowns += 1
    """
)


def _write_plugin(root: Path, package: str, name: str, permissions: list[str], mode: str = "ok") -> None:
    folder = root / package / name
    folder.mkdir(parents=True)
    (root / package / "__init__.py").touch()
    (folder / "__init__.py").touch()
    (folder / "main.py").write_text(PLUGIN_CODE.format(name=name, mode=mode), encoding="utf-8")
    perms = "\n".join(f"  - {p}" for p in permissions) or "  []"
    (folder / "plugin.yaml").write_text(
        f"name: {name}\nversion: 1.0.0\nauthor: test\ndescription: test plugin\n"
        f"entry_point: {package}.{name}.main\nrequired_permissions:\n{perms}\n",
        encoding="utf-8",
    )


@pytest.fixture()
def plugin_root(tmp_path, monkeypatch):
    package = f"otplug_{tmp_path.name.replace('-', '_')}"
    _write_plugin(tmp_path, package, "good_plugin", ["read_quotes"])
    _write_plugin(tmp_path, package, "boom_plugin", ["read_quotes"], mode="boom")
    _write_plugin(tmp_path, package, "slow_plugin", ["read_quotes"], mode="slow")
    _write_plugin(tmp_path, package, "net_plugin", ["read_quotes", "network"])
    monkeypatch.syspath_prepend(str(tmp_path))
    return tmp_path


def test_rediscover_keeps_enabled_plugin_running(plugin_root):
    loader = PluginLoader(str(plugin_root))
    loader.discover()
    rec = asyncio.run(loader.enable("good_plugin@1.0.0"))
    instance = rec.instance

    loader.discover()  # what GET /api/plugins does on every page load

    again = loader.records["good_plugin@1.0.0"]
    assert again.enabled is True
    assert again.instance is instance
    assert loader.records["boom_plugin@1.0.0"].enabled is False


def test_unknown_permission_is_reported_not_hidden(plugin_root):
    loader = PluginLoader(str(plugin_root))
    ids = {r.id for r in loader.discover()}
    assert "net_plugin@1.0.0" not in ids
    [problem] = loader.invalid
    assert problem["manifest_path"].endswith("net_plugin/plugin.yaml")
    assert "unknown permissions: network" in problem["reason"]


def test_dispatcher_delivers_ticks_and_bars_and_isolates_failures(plugin_root):
    loader = PluginLoader(str(plugin_root))
    loader.discover()

    async def scenario():
        good = (await loader.enable("good_plugin@1.0.0")).instance
        await loader.enable("boom_plugin@1.0.0")
        await loader.enable("slow_plugin@1.0.0")
        dispatcher = PluginDispatcher(loader, timeout=0.2)

        await dispatcher.on_tick({"symbol": "nasdaq:aapl", "ltp": 101.5})
        await dispatcher.on_bar_close("NASDAQ:AAPL", "1m", {"t": 1, "o": 1, "h": 1, "l": 1, "c": 1, "v": 900.0})
        assert good.ticks == [("NASDAQ:AAPL", 101.5)]
        assert good.bars == [("NASDAQ:AAPL", "1m", 900.0)]
        assert dispatcher.failures == {"boom_plugin@1.0.0": 1, "slow_plugin@1.0.0": 1}

        await loader.disable("good_plugin@1.0.0")
        await dispatcher.on_tick({"symbol": "NASDAQ:AAPL", "ltp": 102.0})
        assert good.ticks == [("NASDAQ:AAPL", 101.5)]  # disabled plugins get nothing
        assert good.shutdowns == 1

    asyncio.run(scenario())


def test_hub_emits_closed_bars_to_bar_listeners():
    from backend.services.marketdata_hub import MarketDataHub

    hub = MarketDataHub()
    seen = []
    hub.register_bar_listener(lambda symbol, interval, candle: seen.append((symbol, interval, candle["v"])))

    async def scenario():
        # First tick opens the 1m bar; a tick two minutes later closes it.
        await hub._on_tick_for_candles({"symbol": "NASDAQ:AAPL", "ltp": 100.0, "volume": 10, "ts": "2026-12-24T15:00:05Z"})
        await hub._on_tick_for_candles({"symbol": "NASDAQ:AAPL", "ltp": 101.0, "volume": 5, "ts": "2026-12-24T15:02:05Z"})

    asyncio.run(scenario())
    assert ("NASDAQ:AAPL", "1m", 10.0) in seen


@pytest.fixture()
def db_factory():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = factory()
    db.add(User(id="admin-1", email="plugin-admin@example.com", hashed_password="x"))
    db.commit()
    db.close()
    yield factory
    engine.dispose()


def test_create_alert_stores_a_real_alert_for_the_enabling_admin(db_factory, monkeypatch):
    monkeypatch.setattr("backend.alerts.routes._refresh_alert_index", lambda: None)
    ctx = PluginContextImpl(db_factory=db_factory, permissions={"create_alerts"}, user_id="admin-1", plugin_name="demo")
    alert = asyncio.run(ctx.create_alert("NASDAQ:AAPL", "above", 250))
    assert alert["ticker"] == "AAPL" and alert["condition"] == "above" and alert["threshold"] == 250
    assert alert["note"] == "Created by plugin demo"

    db = db_factory()
    try:
        [row] = db.query(AlertORM).all()
        assert row.user_id == "admin-1"
    finally:
        db.close()


def test_create_alert_needs_permission_and_owner(db_factory):
    no_perm = PluginContextImpl(db_factory=db_factory, permissions=set(), user_id="admin-1")
    with pytest.raises(PermissionError, match="create_alerts"):
        asyncio.run(no_perm.create_alert("AAPL", "above", 1))
    no_owner = PluginContextImpl(db_factory=db_factory, permissions={"create_alerts"})
    with pytest.raises(PermissionError, match="no owner"):
        asyncio.run(no_owner.create_alert("AAPL", "above", 1))


def test_example_volume_detector_flags_a_spike():
    from plugins.examples.unusual_volume_detector.main import PluginImpl

    class _Ctx:
        def __init__(self):
            self.lines = []

        def log(self, message):
            self.lines.append(message)

    plugin, ctx = PluginImpl(), _Ctx()

    async def scenario():
        await plugin.on_init(ctx)
        for i in range(20):
            assert await plugin.on_bar_close("NASDAQ:AAPL", {"interval": "1m", "t": i, "v": 100.0}) is None
        # 5m bars keep their own window, so this 5m bar does not count against the 1m average.
        assert await plugin.on_bar_close("NASDAQ:AAPL", {"interval": "5m", "t": 99, "v": 10_000.0}) is None
        return await plugin.on_bar_close("NASDAQ:AAPL", {"interval": "1m", "t": 20, "v": 250.0})

    flag = asyncio.run(scenario())
    assert flag["multiple"] == pytest.approx(2.5)
    assert "2.5x its 20-bar average" in ctx.lines[-1]


def test_hub_ticks_reach_plugins_end_to_end(plugin_root):
    """Real hub -> dispatcher -> plugin: ticks and the bars they close are both delivered."""
    from backend.services.marketdata_hub import MarketDataHub

    loader = PluginLoader(str(plugin_root))
    loader.discover()
    hub = MarketDataHub()
    dispatcher = PluginDispatcher(loader)

    async def scenario():
        good = (await loader.enable("good_plugin@1.0.0")).instance
        dispatcher.start(hub)
        await hub._emit_tick({"symbol": "NASDAQ:MSFT", "ltp": 400.0, "volume": 7, "ts": "2026-12-24T15:00:05Z"})
        await hub._emit_tick({"symbol": "NASDAQ:MSFT", "ltp": 401.0, "volume": 3, "ts": "2026-12-24T15:02:05Z"})
        dispatcher.stop()
        await hub._emit_tick({"symbol": "NASDAQ:MSFT", "ltp": 402.0, "volume": 1, "ts": "2026-12-24T15:04:05Z"})
        return good

    good = asyncio.run(scenario())
    assert good.ticks == [("NASDAQ:MSFT", 400.0), ("NASDAQ:MSFT", 401.0)]
    assert ("NASDAQ:MSFT", "1m", 7.0) in good.bars
