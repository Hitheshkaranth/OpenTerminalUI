# Architecture

OpenTerminalUI is one FastAPI backend (Python 3.11) and one React single-page app. In Docker both ship in a single image: the frontend is built with Vite and served by FastAPI on port 8000, next to PostgreSQL and Redis containers. In local development Vite serves the frontend on port 5173 and proxies `/api` to the backend.

This page describes the code as it is on `main`. For data sources see [Data Providers](Data-Providers). For the agent see [AI Agent](AI-Agent). For plugins see [Plugins](Plugins).

## System overview

```
Browser (React 18 + TypeScript, Vite build)
  zustand stores · TanStack Query · axios /api client · WebSocket clients
        │  HTTPS /api/*                      │  WS /api/ws/quotes, /api/ws/us-quotes,
        │  (Bearer JWT, X-CSRF-Token)        │     /api/ws/alerts, /api/ws/depth (?token=)
        ▼                                    ▼
┌─────────────────────────────────────────────────────────────────────┐
│ FastAPI app (backend/main.py)                                       │
│  RequestId → CORS → CSRF → Auth middleware → api_router (/api/...)  │
│  /health  /ready  /healthz  /metrics-lite  · SPA fallback for UI    │
│                                                                     │
│  Routes ──► services / domain packages ──► UnifiedFetcher,          │
│                                            ChartDataProvider,       │
│                                            AdapterRegistry          │
│                                                                     │
│  Background tier (RUN_BACKGROUND_SERVICES=1):                       │
│   MarketDataHub (Kite WS, Finnhub WS, 2 s polling)                  │
│     └─ CandleAggregator (1m/5m/15m) ─► tick + bar listeners:        │
│          alert evaluator · paper engine · plugin dispatcher         │
│   news ingestor · instruments loader · PCR snapshots ·              │
│   scanner alerts · dossier / screen / filings monitors              │
└──────────────┬───────────────────────────┬──────────────────────────┘
               │                           │
     ┌─────────▼─────────┐       ┌─────────▼────────────────────────┐
     │ External sources  │       │ Storage                           │
     │ Kite, NSE, Yahoo, │       │ SQLite (dev) / PostgreSQL         │
     │ Alpaca, FMP,      │       │ Redis: L2 cache + quote bus       │
     │ Finnhub, FRED,    │       │ SQLite cache file (L3)            │
     │ SEC, AMFI, LLMs…  │       │ Parquet bar archive (data/bars)   │
     └───────────────────┘       └──────────────────────────────────┘
```

## Backend layout

All backend code is under `backend/`. Most HTTP routes live in `backend/api/routes/`. Some domains keep their routes in their own package, and `backend/api/router.py` mounts all of them under `/api`.

| Path | What it holds |
|---|---|
| `main.py` | App factory, lifespan (startup/shutdown), middleware, health endpoints, SPA fallback |
| `api/router.py`, `api/routes/` | Route modules (stocks, chart, quotes, screener, portfolio, alerts, paper, agent, plugins, providers, provider_keys, stream, …) |
| `api/deps.py` | Shared dependencies: the `UnifiedFetcher` singleton, the chart provider |
| `equity/routes/`, `equity/services/` | Equity routes (auth, stocks, chart, portfolio, mutual funds, shareholding, earnings, …) and their services |
| `fno/` | Indian F&O: option chain, Greeks, OI, PCR, futures, strategy, expiry, flow |
| `auth/` | JWT helpers (`jwt.py`), auth middleware, CSRF middleware, role checks (`deps.py`) |
| `core/` | Provider clients (`kite_client`, `nse_client`, `yahoo_client`, `fmp_client`, `finnhub_client`), `unified_fetcher.py`, `provenance.py`, backtesting, technicals, valuation, risk maths |
| `adapters/` | Pluggable market-data adapters (Kite, Alpaca, Yahoo, crypto, Alpha Vantage, US options, mock) and `registry.py` with failover |
| `providers/chart_data.py` | OHLCV waterfall for charts (India and US), backed by the tiered OHLCV cache |
| `services/` | Market data hub, candle aggregator, Kite and Finnhub streams, US tick stream, Redis quote bus, forex, commodities, economics, LLM clients, and more |
| `realtime/` | Binance futures feed for crypto derivatives (`binance_ws.py`): REST poll for funding and open interest, WebSocket for liquidations |
| `bg_services/` | News ingestor, instruments loader, PCR snapshot, scanner alert scheduler |
| `alerts/` | Alert rules, evaluator service, delivery (in-app, webhook, Telegram, Discord) |
| `paper_trading/` | Simulated paper-trading engine. Fills are simulated against live ticks. It never places broker orders |
| `plugins/` | Plugin loader, dispatcher (2 s per-hook timeout), context, base class. Plugin code lives in the repo-root `plugins/` folder |
| `agent/` | AI research agent: orchestrator, tools, debate, ensemble, strategy loop, grounding and claim checks |
| `mcp/` | MCP server (stdio) and an HTTP router at `/api/mcp` authenticated with `X-API-Key` |
| `screener/`, `scanner_engine/`, `breakout_engine/`, `screen_monitoring/` | Screener, scanners, breakout detection, scheduled screen runs |
| `research_dossiers/`, `research_inbox/`, `research_autopilot/`, `filings_rag/`, `filings_watch/`, `nlp/` | Research workflows, filings retrieval and analysis |
| `portfolio_lab/`, `portfolio_backtests/`, `model_lab/`, `experiments/`, `risk_engine/`, `oms/`, `tca/` | Portfolio and model labs, risk, order-management and compliance views, transaction-cost analysis |
| `shared/` | DB engine/session (`db.py`), multi-tier cache (`cache.py`), HTTP client, market classifier, NSE session, rate limiter |
| `db/` | ORM models, database URL handling (`base.py`), OHLCV tiered cache |
| `alembic/`, `alembic.ini` | Schema migrations |
| `config/` | Settings (`settings.py`, pydantic), security checks, env loading, YAML config for alerts, polling and screeners |
| `tests/` | Pytest suite |

## Startup and shutdown

`backend/main.py` uses a FastAPI lifespan built on an `AsyncExitStack`. Each service registers its stop function right after it starts. Shutdown therefore runs in reverse order, and a failure in one stop never blocks the others.

On startup:

1. `validate_runtime_secrets()` refuses to start outside development without the required secrets.
2. `init_db()` runs `create_all` plus small dev shims, but only in development or when `OPENTERMINALUI_AUTO_SCHEMA=1`. In production Alembic owns the schema (see below).
3. The shared `UnifiedFetcher` and the multi-tier cache are initialized.
4. If `RUN_BACKGROUND_SERVICES` is not `0`, the background tier starts in this order:
   - prefetch worker (only when `OPENTERMINALUI_PREFETCH_ENABLED=1`)
   - instruments loader (refreshes every 24 h)
   - news ingestor (every 3 minutes)
   - PCR snapshot service (every 30 minutes)
   - **MarketDataHub**
   - alert evaluator, paper engine and plugin dispatcher, each attached to the hub
   - scanner alert scheduler (every 900 s)
   - research dossier monitor, screen monitor, filings watch

With `RUN_BACKGROUND_SERVICES=0` the process serves the API only. The intended scaling model is one engine replica with background services and any number of API-only replicas. `WEB_CONCURRENCY > 1` starts a copy of every background service per worker, so keep it at 1 on the engine replica.

The Docker entrypoint (`backend/entrypoint.sh`) requires `OPENTERMINALUI_ENV` to be set. It runs `alembic upgrade head` (skipped with `RUN_MIGRATIONS=0`), seeds the first admin account from `BOOTSTRAP_ADMIN_*` with `scripts/seed_admin.py`, then starts uvicorn on port 8000.

### Health endpoints

| Endpoint | Purpose |
|---|---|
| `GET /health` | Liveness only, no dependencies |
| `GET /ready` (alias `/health/ready`) | Database, Redis (if configured) and hub (if this process runs it). Returns 503 when not ready. The Docker healthcheck uses it |
| `GET /healthz` | Readiness plus cache health and hub client and subscription counts |
| `GET /metrics-lite` | WebSocket client and subscription counts, scanner alert status, Kite stream status |

`/docs`, `/redoc` and `/openapi.json` exist only in development.

## Middleware order

Starlette runs the last-added middleware first, so a request passes through them in this order:

1. `RequestIdMiddleware`: every response and log line carries `X-Request-ID`.
2. `CORSMiddleware`: origins from `OPENTERMINALUI_CORS_ORIGINS`. It is outermost so preflights and 401s carry CORS headers.
3. `CsrfProtectMiddleware`: double-submit cookie (`_csrf_token` cookie plus `X-CSRF-Token` header) on state-changing requests. Requests with `X-API-Key` and WebSocket upgrades are skipped.
4. `AuthMiddleware`: validates the bearer token on `/api/*`, except an explicit allowlist (auth endpoints, health) and the `X-API-Key` public routes (`/api/v1/quote/`, `/api/v1/ohlcv/`, `/api/v1/fundamentals/`, …).

Auth endpoints are rate-limited with slowapi (for example login `5/minute`, refresh `30/minute`, register `5/hour`).

## Market data hub

`backend/services/marketdata_hub.py` (re-exported as `backend.shared.ws_manager`) fans live prices out to browsers and to in-process listeners.

```
Kite WebSocket (NSE/BSE, needs a valid access token) ─┐
Finnhub WebSocket (US, needs FINNHUB_API_KEY)  ───────┼─► Redis quote bus ("quotes:<market>")
2 s polling loop for symbols no stream covers ────────┘     (in-process if Redis is absent)
                                                              │
                                                              ▼
                                         MarketDataHub._on_bus_message
                                           ├─ broadcast tick to subscribed /api/ws/quotes clients
                                           └─ tick listeners: alert evaluator, paper engine,
                                              plugin dispatcher (on_tick), CandleAggregator
                                                              │
                                   CandleAggregator: 1m, 5m, 15m buckets per symbol
                                     ├─ partial candles  → WS clients (throttled)
                                     └─ closed candles   → WS clients ("closed")
                                                         → bar listeners (plugins: on_bar_close,
                                                           bar["interval"] set)
                                                         → Redis "bars:<market>" (aggregator instance only)
```

Details:

- Clients subscribe with tokens like `NSE:RELIANCE` or `NASDAQ:AAPL`. Defaults: 100 symbols per connection (`WS_MAX_SYMBOLS_PER_CONN`) and 2000 in total (`WS_MAX_TOTAL_SYMBOLS`).
- Every hub subscribes to all US and India markets on the bus. With several backend instances sharing Redis, one instance holds the `lock:candle_aggregator` lock and builds candles, and the others relay its bars. Without Redis the single instance is always the aggregator.
- Each client gets its own send queue and writer task, so one slow socket cannot stall the others.
- A market-status loop broadcasts open and closed state. NFO symbols not covered by Kite fall back to option-chain polling every 30 s.
- `/api/ws/us-quotes` is a separate US tick service (`services/us_tick_stream.py`). Alpaca IEX WebSocket is primary, Finnhub WebSocket is secondary, and it publishes provider-health messages. `/api/ws/alerts` pushes alert events. `/api/ws/depth` serves order-book snapshots, which are synthetic and labelled so (see [Data Providers](Data-Providers#provenance-labels)).
- WebSockets authenticate with `?token=<access token>`. A socket without a valid token is closed with code 4401.

## Authentication and roles

- `POST /api/auth/login` returns an access token (HS256 JWT, 15 minutes) and a refresh token (1 day). Both carry `sub`, `email`, `role` and `type`.
- Refresh tokens are stored server-side by `jti`. `POST /api/auth/refresh` rotates them: the old token is revoked and a new pair issued. Replaying an already-rotated token revokes every session of that user.
- Changing or resetting a password revokes all refresh tokens. Password-reset tokens last 30 minutes and stop working once the password changes.
- Roles are `viewer` < `trader` < `admin`, enforced with `require_role(...)`. Admin-only areas include provider key management and enabling plugins.
- Public, read-only `/api/v1/...` routes authenticate with an `X-API-Key` header instead of a JWT. The HTTP MCP router uses API keys too.
- The frontend keeps the access token in memory and `localStorage`, attaches `Authorization: Bearer …`, and on a 401 runs a single shared refresh before retrying.

`OPENTERMINALUI_ENV` controls safety defaults. Unset means production: secrets are required, SQLite is refused, and auth cannot be switched off. Development values (`development`, `dev`, `local`, `test`) relax this for single-user local use.

## Database

- SQLAlchemy 2, sync engine (`backend/shared/db.py`).
- **SQLite** (`OPENTERMINALUI_SQLITE_URL`, default `sqlite:///data/openterminalui.db`) is for development. Outside development it is refused unless `ALLOW_SQLITE_IN_PRODUCTION=1` (single-node self-hosting only).
- **PostgreSQL** via `DATABASE_URL`. Docker Compose defaults to its bundled `postgres:16-alpine`. `postgresql://` URLs are converted to the `psycopg` (sync) or `asyncpg` (async) driver. Pool settings: `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_POOL_RECYCLE`, `DB_POOL_PRE_PING`.
- **Alembic** migrations are in `backend/alembic/versions/`. The latest is `0020_tenant_ownership`. Run them with `alembic -c backend/alembic.ini upgrade head`. The Docker entrypoint does this automatically.

## Caching

| Layer | Where | Notes |
|---|---|---|
| L1 | In-process memory (`backend/shared/cache.py`) | Bounded by `CACHE_L1_MAX_ENTRIES` (default 5000) |
| L2 | Redis (`REDIS_URL`) | Optional. If Redis is unreachable the cache drops to L1 + L3 and re-probes Redis periodically |
| L3 | SQLite file (`OPENTERMINALUI_CACHE_DB`, default `trade_screens_cache.db`) | Persists across restarts |
| OHLCV tiers | `backend/db/ohlcv_cache.py` | Hot in-memory (`OHLCV_HOT_TTL_SECONDS`, 300), warm SQLite (`OHLCV_WARM_TTL_SECONDS`, 86400), cold Parquet files under `OHLCV_COLD_ROOT` (`data/bars`). Chart requests with an explicit range read these tiers first and backfill only the missing ranges |

`CHART_CACHE_TTL` (default 900 s) controls cached chart responses. Redis also carries the quote bus described above. Cache entries are signed with `CACHE_SIGNING_KEY`.

## Frontend layout

`frontend/` is React 18 + TypeScript built with Vite 6, styled with Tailwind CSS. Charts use `lightweight-charts` v5 (plus Recharts for analytics). Routing uses React Router v7.

```
frontend/src/
  App.tsx            Route table: /home, /equity/*, /fno/*, /backtesting/*, /account/*,
                     auth pages, shared research links, legacy redirects
  equity/ fno/       Section layouts (EquityLayout, FnoLayout); fno/ also has its own pages, api, hooks
  pages/             Screen components (stock detail, screener, portfolio, alerts, paper,
                     settings, plugins, chart workstation, research, cockpit, …)
  components/        UI by domain (chart, screener, portfolio, settings, research, layout,
                     terminal design-system primitives, common/ProvenanceChip, …)
  api/               axios client (base.ts: baseURL /api, auth header, refresh-on-401)
                     and one module per domain
  store/             zustand stores (chart, workstation, settings, screener, alerts,
                     notifications, navigation, watchlist view, shortcuts, …)
  realtime/          WebSocket hooks (useQuotesStream, useUsQuotesStream), wsAuth
  contexts/          AuthContext, crosshair sync, symbol linking
  hooks/             Data hooks (useStockData, useChart, useAlerts, …)
  i18n/              t() translation, English and Simplified Chinese dictionaries
  lib/queryClient.ts TanStack Query defaults (30 s staleTime, 5 min gcTime, 1 retry)
  workspace/         Workspace presets, portable layouts, saved-view restore
```

- **Server state** goes through TanStack Query. **Client state** (settings, chart layouts, workspace) lives in zustand stores, some persisted to `localStorage`.
- **Live data**: `useQuotesStream` keeps one socket to `/api/ws/quotes` and stores ticks and candles by token in a zustand store, which charts and tables read.
- **i18n**: `frontend/src/i18n/index.ts` uses the English text itself as the lookup key, so `t("Settings")` returns 设置 in Chinese and untranslated strings fall back to English. The language is detected from the browser on first load and persisted. You can switch it from the footer selector, the top-bar 中文/EN button, Account profile, or Settings.

## Key file map

| Concern | File |
|---|---|
| App startup, middleware, health | `backend/main.py` |
| Route registration | `backend/api/router.py` |
| Live hub | `backend/services/marketdata_hub.py` |
| Candle aggregation | `backend/services/candle_aggregator.py` |
| Quote bus (Redis or in-process) | `backend/services/redis_quote_bus.py` |
| Kite / Finnhub streams | `backend/services/kite_stream.py`, `backend/services/finnhub_ws.py` |
| US tick stream (Alpaca + Finnhub) | `backend/services/us_tick_stream.py` |
| WebSocket endpoints | `backend/api/routes/stream.py` |
| Quote/history/snapshot fallbacks | `backend/core/unified_fetcher.py` |
| Adapter chains and failover | `backend/adapters/registry.py`, `backend/core/failover.py` |
| Chart OHLCV waterfall | `backend/providers/chart_data.py` |
| Provenance labels | `backend/core/provenance.py`, `frontend/src/components/common/ProvenanceChip.tsx` |
| Provider status and keys | `backend/api/routes/providers.py`, `backend/api/routes/provider_keys.py` |
| JWT, auth, CSRF | `backend/auth/jwt.py`, `backend/auth/middleware.py`, `backend/auth/csrf.py`, `backend/equity/routes/auth.py` |
| DB engine and URL rules | `backend/shared/db.py`, `backend/db/base.py` |
| Cache | `backend/shared/cache.py`, `backend/db/ohlcv_cache.py` |
| Plugins | `backend/plugins/loader.py`, `dispatcher.py`, `context.py`, `base.py`, examples in `plugins/examples/` |
| Paper engine | `backend/paper_trading/service.py` |
| Alerts | `backend/alerts/service.py`, `backend/alerts/delivery.py` |
| Frontend routes | `frontend/src/App.tsx` |
| Frontend API client | `frontend/src/api/base.ts` |
| Live quotes hook | `frontend/src/realtime/useQuotesStream.ts` |
| Translations | `frontend/src/i18n/index.ts`, `frontend/src/i18n/locales/` |

## Request and data-flow examples

### Opening a stock page

1. The page calls `/api/stocks/...` endpoints through the axios client with the bearer token.
2. The route asks `UnifiedFetcher.fetch_stock_snapshot()`, which calls NSE (Indian symbols), Yahoo, FMP and Finnhub in parallel and merges the fields.
3. `provenance_from_snapshot()` attaches `{source, quality, as_of, latency_ms, note}`, and the UI shows it as a `ProvenanceChip` (LIVE, DELAYED, CACHED, SYNTHETIC or NO DATA).

### Loading a chart

1. The chart requests `GET /api/chart/{ticker}` with an interval and a period or start/end.
2. `ChartDataProvider.get_ohlcv()` classifies the symbol as India or US, reads the hot, warm and cold OHLCV tiers, and fetches only the missing ranges through the provider waterfall (see [Data Providers](Data-Providers#charts)).
3. The frontend subscribes the same symbol on `/api/ws/quotes` and merges partial and closed candles into the last bar.

### A live tick reaching a plugin

1. Kite streams a tick for `NSE:INFY` and the hub publishes it on the quote bus.
2. The hub broadcasts it to subscribed sockets and calls the tick listeners. The plugin dispatcher calls `on_tick` for every enabled plugin, each with a 2 s timeout.
3. When the 1m bucket rolls over, the aggregator closes the bar, the hub broadcasts it as `closed`, and the dispatcher calls `on_bar_close` with `bar["interval"] = "1m"`. A plugin may then call `context.log(...)` or, with the `create_alerts` permission, `context.create_alert(...)`.

### Saving a provider key

1. An admin saves keys in **Settings → Data Providers**, which sends `PUT /api/settings/provider-keys`.
2. The backend writes them into the root `.env` under a `# managed by Settings → Data Providers` marker, updates `os.environ`, and replies with which keys were applied live and which need a restart (see [Data Providers](Data-Providers#managing-keys-in-settings)).
