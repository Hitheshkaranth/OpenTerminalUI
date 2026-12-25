# Plugins

A plugin is a Python package with a `plugin.yaml` manifest. The backend discovers it, an admin enables it, and from then on it receives live ticks and closed bars from the market data hub. Plugins can read quotes and history, read the enabling admin's holdings, create price alerts and write to the backend log.

**Security first:** plugins run as trusted Python code inside the backend process. There is no sandbox, no network isolation and no resource limit. Permissions only gate the helper methods on the plugin context; plugin code can still import anything, read environment variables and call the network. Only enable plugins whose code you have read.

Code: `backend/plugins/` (`loader.py`, `dispatcher.py`, `context.py`, `base.py`). Examples: `plugins/examples/`.

---

## Folder layout

The loader scans the `plugins/` folder in the repository (recursively) for files named `plugin.yaml`. Each plugin is an importable package:

```
plugins/
  __init__.py
  my_plugins/
    __init__.py
    big_bar_logger/
      __init__.py
      plugin.yaml
      main.py        # defines class PluginImpl(Plugin)
```

`entry_point` is a dotted module path imported with `importlib`, so it must be importable from the backend's working directory (the repository root, or `/app` in Docker). Every folder on the path needs an `__init__.py`.

In Docker the `plugins/` folder is copied into the image, so rebuild the backend image after adding or changing a plugin (`docker compose up --build`, or `docker compose watch`, which rebuilds on changes to `./plugins`).

---

## plugin.yaml

```yaml
name: big_bar_logger
version: 0.1.0
author: Your Name
description: Logs a closed 5m bar that moved more than 2% from open to close
dependencies: []
entry_point: plugins.my_plugins.big_bar_logger.main
required_permissions:
  - read_quotes
```

| Field | Required | Notes |
|---|---|---|
| `name` | yes | Together with `version` forms the plugin id `name@version` |
| `version` | yes | |
| `author` | yes | |
| `description` | yes | Shown on the Plugins page |
| `entry_point` | yes | Module that defines `PluginImpl` |
| `required_permissions` | yes | List; may be empty (`[]`) |
| `dependencies` | no | Informational only. Nothing installs packages; add real dependencies to `backend/requirements.txt` |

### Validation

A manifest is rejected, with the reason logged and returned under `invalid` by `GET /api/plugins`, when:

- the YAML cannot be read, or is not a mapping;
- a required field is missing (`missing fields: ...`);
- `required_permissions` contains anything other than the four permissions below (`unknown permissions: network (allowed: create_alerts, execute_scripts, read_portfolio, read_quotes)`).

Rejected manifests are not listed as plugins. The Plugins page does not show the `invalid` list yet; check the backend log or call the API.

### Permissions

| Permission | Unlocks |
|---|---|
| `read_quotes` | `context.get_quote`, `context.get_history` |
| `read_portfolio` | `context.read_portfolio` |
| `create_alerts` | `context.create_alert` |
| `execute_scripts` | Accepted by the validator, but no context method uses it yet |

Calling a method without its permission raises `PermissionError("Plugin permission denied: ...")`.

---

## PluginImpl and hooks

The entry-point module must define a class named `PluginImpl` that subclasses `backend.plugins.base.Plugin`. It is instantiated with no arguments.

| Hook | When it is called |
|---|---|
| `async on_init(self, context)` | Required. Once, when the plugin is enabled (or re-enabled by a reload). Keep the `context` |
| `async on_tick(self, symbol, tick)` | Every live tick the hub receives |
| `async on_bar_close(self, symbol, bar)` | Every closed bar from the live candle aggregator |
| `async on_portfolio_update(self, portfolio)` | Defined on the base class, but nothing calls it yet |
| `async on_shutdown(self)` | When the plugin is disabled or reloaded, and when the app stops |

What the hooks receive:

- `symbol`: the hub symbol, upper-cased, usually `EXCHANGE:TICKER` (for example `NASDAQ:AAPL`, `NSE:RELIANCE`). Handle bare tickers too.
- `tick`: the hub's tick payload, a copy. It always has `symbol` and `ltp`; most feeds add `change`, `change_pct`, `volume` and `ts`.
- `bar`: `{"t": <bar start, epoch ms>, "o", "h", "l", "c", "v", "interval"}`. The aggregator closes `1m`, `5m` and `15m` bars, so check `bar["interval"]` and keep separate state per interval.

Ticks and bars only exist for symbols the hub is streaming, which depends on what users have open or are watching and which providers are configured. A plugin does not choose its symbols.

The return value of a hook is ignored by the dispatcher (the examples return a flag dict, which is handy in tests).

---

## The dispatcher

`backend/plugins/dispatcher.py` registers with the market data hub at startup and fans each event out to every enabled plugin concurrently.

- **Timeout:** each hook call is limited to 2 seconds (`HOOK_TIMEOUT_SECONDS`). A call that runs longer is cancelled and counted as a failure.
- **Isolation:** an exception or timeout in one plugin is logged and counted in `dispatcher.failures[plugin_id]`; other plugins and the hub keep running.
- **Async only:** the timeout applies to coroutines. A hook that blocks the event loop (synchronous network calls, `time.sleep`, heavy CPU work) stalls the whole backend. Use `httpx.AsyncClient`, and push slow work into a background task with `asyncio.create_task`, as `unusual_mentions_detector` does.
- `on_init` runs when the plugin is enabled and is not under the 2-second limit, but it blocks the enable request, so keep it short.
- The dispatcher only runs in a process with background services on (`RUN_BACKGROUND_SERVICES=1`, the default).

---

## PluginContext API

`on_init` receives a `PluginContextImpl` (`backend/plugins/context.py`):

| Method | Permission | Returns |
|---|---|---|
| `await get_quote(symbol)` | `read_quotes` | The same stock snapshot the Security Hub uses, including its provenance |
| `await get_history(symbol, range_str="6mo", interval="1d")` | `read_quotes` | OHLCV history from the unified fetcher |
| `await create_alert(symbol, condition, value, note="")` | `create_alerts` | Creates a real price alert (`condition` is `"above"` or `"below"`) owned by the admin who enabled the plugin. Raises `PermissionError` if the plugin was enabled without a signed-in user, and `ValueError` if the alert is rejected |
| `await read_portfolio()` | `read_portfolio` | `{"items": [{id, ticker, quantity, avg_buy_price, buy_date}, ...]}`: the enabling admin's holdings (empty if there is no owner) |
| `log(message)` | none | Writes `[plugin <name>] <message>` to the backend log at INFO level. Not async |

Also available: `context.permissions` (set of granted permissions), `context.user_id` and `context.plugin_name`.

**Where output shows up:** today plugin output surfaces only through the backend log (`context.log`) and through alerts created with `create_alert`, which appear in that admin's Alerts. There is no on-screen panel for plugin output yet.

---

## Enable, disable, reload

On the **Plugins** page (System → Plugins, `/equity/plugins`) each discovered plugin shows its id, description, permissions and **Enable/Disable** and **Reload** buttons.

| API | Who | Effect |
|---|---|---|
| `GET /api/plugins` | any signed-in user | Rescans manifests; returns `items` and `invalid`. Enabled plugins keep running across rescans |
| `POST /api/plugins/{id}/enable` | admin | Imports the entry point, calls `on_init`. The enabling admin becomes the plugin's owner |
| `POST /api/plugins/{id}/disable` | admin | Calls `on_shutdown` and stops delivery |
| `POST /api/plugins/{id}/reload` | admin | Re-imports the module so code changes apply. An enabled plugin is shut down and re-enabled with the same owner; a disabled plugin stays disabled |

`{id}` is `name@version` (URL-encode `@` as `%40` if your client needs it).

Limits of the current runtime:

- Enabled state lives in memory. After a backend restart every plugin is disabled until an admin enables it again.
- State is per process. With several backend replicas, a plugin is enabled only in the replica that handled the request, and only a replica with background services receives ticks.
- Changing `version` in `plugin.yaml` creates a new plugin id.

---

## Minimal example

`plugins/my_plugins/big_bar_logger/main.py`, with the manifest shown above:

```python
from __future__ import annotations

from backend.plugins.base import Plugin, PluginContext

MOVE_PCT = 2.0


class PluginImpl(Plugin):
    name = "big_bar_logger"
    version = "0.1.0"

    async def on_init(self, context: PluginContext):
        self.context = context
        context.log("big_bar_logger ready")

    async def on_bar_close(self, symbol: str, bar: dict):
        if bar.get("interval") != "5m":
            return None
        open_, close = float(bar.get("o") or 0), float(bar.get("c") or 0)
        if open_ <= 0:
            return None
        move = (close - open_) / open_ * 100
        if abs(move) >= MOVE_PCT:
            self.context.log(f"{symbol} 5m bar moved {move:+.2f}% (open {open_}, close {close})")
            return {"symbol": symbol, "move_pct": move, "time": bar.get("t")}
        return None
```

Add `plugins/my_plugins/__init__.py` and `plugins/my_plugins/big_bar_logger/__init__.py` (both empty), open the Plugins page as an admin and press **Enable**. Matching bars produce log lines such as:

```
[plugin big_bar_logger] NASDAQ:AAPL 5m bar moved +2.50% (open 100.0, close 102.5)
```

---

## Testing a plugin

Drive the loader and dispatcher directly; no server, market feed or network is needed.

```python
import asyncio
from backend.plugins.dispatcher import PluginDispatcher
from backend.plugins.loader import PluginLoader

def test_big_bar_logger_flags_a_big_bar():
    loader = PluginLoader("plugins/my_plugins")
    loader.discover()

    async def scenario():
        plugin = (await loader.enable("big_bar_logger@0.1.0")).instance
        dispatcher = PluginDispatcher(loader)
        await dispatcher.on_bar_close("NASDAQ:AAPL", "5m", {"t": 1, "o": 100, "h": 103, "l": 99, "c": 102.5, "v": 1})
        assert dispatcher.failures == {}
        assert await plugin.on_bar_close("NASDAQ:AAPL", {"interval": "5m", "o": 100, "c": 102.5}) is not None

    asyncio.run(scenario())
```

Reference tests:

- `backend/tests/test_plugin_runtime.py`: discovery keeps running plugins, unknown permissions are reported, ticks and bars reach enabled plugins, failing and slow plugins are isolated, `create_alert` stores a real alert for the enabling admin, the volume example flags a spike.
- `backend/tests/test_unusual_mentions_plugin.py`: mocks HTTP with `httpx.MockTransport` (inject a client through `PluginImpl(client=...)`) to cover the no-key, rate-limit (429), empty-response, caching and scope cases, so CI needs no API key.

Run them with:

```bash
pytest backend/tests/test_plugin_runtime.py backend/tests/test_unusual_mentions_plugin.py
```

---

## Bundled examples

| Plugin | Permissions | Status |
|---|---|---|
| `unusual_volume_detector` | `read_quotes`, `create_alerts` | Working. Logs a closed bar whose volume is more than 2x the average of the previous 20 bars, tracked per symbol and interval. Does not create alerts |
| `unusual_mentions_detector` | `read_quotes` | Working, opt-in. See below |
| `rsi_divergence_scanner` | `read_quotes`, `create_alerts` | Skeleton: logs on init, hooks do nothing yet |
| `sector_rotation_monitor` | `read_quotes`, `read_portfolio` | Skeleton: logs on init, hooks do nothing yet |

### unusual_mentions_detector (AssetFeed)

Flags a US stock or coin whose latest daily mention count on [AssetFeed](https://assetfeed.com/market-data/api) jumps against its own previous 30 days.

- **Opt-in:** set `ASSETFEED_API_KEY` (commented entry in `.env.example`). Without it, `on_init` logs one line and the plugin makes no network calls. Docker Compose passes it from `.env` to the backend container.
- **Signal:** the latest day has at least 25 mentions and is either 3x the trailing mean or 3 standard deviations above it, with at least 8 days of history. Each symbol and day is flagged once.
- **Lean:** AssetFeed's Sentiment Index (0–100) is reported with the flag: "leans good" at 60 or above, "leans bad" at 40 or below, otherwise neutral.
- **Scope:** US stocks and a fixed list of major coins (including Nano/XNO). NSE/BSE and other Indian symbols are skipped.
- **Network:** calls only `https://api.assetfeed.com/api/v2`, at most once per symbol every 6 hours, from a background task so the hook returns immediately. On HTTP 429 it pauses all lookups (using `Retry-After` or the credits reset time, otherwise exponential backoff from 60 s up to 1 hour).
- **Output:** a log line naming AssetFeed as the source and the as-of date, worded as an attention flag, for example: `Attention flag (not a buy/sell call): NASDAQ:AAPL had 900 mentions on 2026-12-20 UTC, 9.0x its 29-day average of 100; leans good (72/100). Source: AssetFeed, as of 2026-12-20.`

An attention flag says people are talking about a symbol far more than usual. It says nothing about where the price goes next.

---

## Not built yet

- An on-screen panel for plugin output (today: backend log and alerts).
- A sandbox, resource limits or a network permission for plugins.
- Persisted enabled state and multi-replica coordination.
- `on_portfolio_update` delivery and an `execute_scripts` capability.
- A plugin registry or marketplace (the Plugins page shows a placeholder).
