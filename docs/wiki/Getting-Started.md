# Getting Started

This page covers installing OpenTerminalUI, logging in for the first time, configuring keys, and fixing common problems.

---

## Prerequisites

| Install route | You need |
|---|---|
| Docker (recommended) | Docker with Compose v2, and the Docker daemon running |
| Local (no Docker) | Python 3.11+, Node 22.12+ with npm, git |

API keys are optional. Without them the app uses free fallback sources (for example yfinance), and anything that is not live data is labelled in the UI.

---

## One-command install

```bash
git clone https://github.com/Hitheshkaranth/OpenTerminalUI.git
cd OpenTerminalUI
./install.sh                # macOS / Linux / WSL
```

On Windows, run `./install.ps1` from PowerShell. `make install` (or `make up`) runs `install.sh`.

What the installer does:

1. Copies `.env.example` to `.env` if `.env` does not exist. An existing `.env` is kept; only blank values are filled.
2. Generates `JWT_SECRET_KEY`, `CACHE_SIGNING_KEY`, `REDIS_PASSWORD` and `POSTGRES_PASSWORD`.
3. Sets `BOOTSTRAP_ADMIN_EMAIL` (default `admin@openterminal.local`) and generates a unique `BOOTSTRAP_ADMIN_PASSWORD`.
4. Picks a mode: **Docker** if Docker Compose is installed and the daemon is running, otherwise **local**. Force one with `OTUI_MODE=docker ./install.sh` or `OTUI_MODE=local ./install.sh` (PowerShell: `$env:OTUI_MODE="docker"; ./install.ps1`).
5. Builds and starts the app at http://localhost:8000 (override with `APP_PORT`) and prints the admin login.

Local mode also sets `OPENTERMINALUI_ENV=development` (it runs on SQLite, which production mode refuses), installs `backend/requirements.txt` into `.venv`, builds the frontend, runs Alembic migrations, seeds the admin and runs uvicorn in the foreground.

---

## Docker Compose by hand

`docker-compose.yml` defines three services. There are no Compose profiles.

| Service | Image | Port | Notes |
|---|---|---|---|
| `backend` | built from `Dockerfile` (`openterminalui:latest`) | `${APP_PORT:-8000}:8000` | Serves the API and the built frontend |
| `postgres` | `postgres:16-alpine` | `127.0.0.1:${POSTGRES_PORT:-5432}:5432` | Bound to localhost only |
| `redis` | `redis:7-alpine` | none | Reachable only on the Compose network, password-protected |

There is no separate frontend container: the Dockerfile builds the frontend and the backend serves it.

```bash
cp .env.example .env
# Set these (generate each secret with: openssl rand -hex 32):
#   JWT_SECRET_KEY, CACHE_SIGNING_KEY, REDIS_PASSWORD, POSTGRES_PASSWORD
#   BOOTSTRAP_ADMIN_PASSWORD   (so an admin is created on first start)
docker compose up -d --build
```

Compose refuses to start if `JWT_SECRET_KEY`, `CACHE_SIGNING_KEY`, `REDIS_PASSWORD` or `POSTGRES_PASSWORD` is missing. `OPENTERMINALUI_ENV` defaults to `production` in Compose.

On container start, `backend/entrypoint.sh` runs `alembic upgrade head` (unless `RUN_MIGRATIONS=0`), runs `scripts/seed_admin.py`, then starts uvicorn on port 8000.

Inside Docker, `LM_STUDIO_BASE_URL` defaults to `http://host.docker.internal:1234/v1` so the container can reach LM Studio on the host.

Prebuilt images for amd64 and arm64 are pushed to GHCR (`ghcr.io/hitheshkaranth/openterminalui`) for each published release. See the [Releases](https://github.com/Hitheshkaranth/OpenTerminalUI/releases) page for the pull command.

---

## Manual development setup

Run the backend and the Vite dev server separately for hot reload.

### Backend

```bash
python3.11 -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt   # includes requirements.txt
cp .env.example .env                   # set OPENTERMINALUI_ENV=development and the secrets
PYTHONPATH=. alembic -c backend/alembic.ini upgrade head
PYTHONPATH=. python scripts/seed_admin.py     # or: make seed-admin
PYTHONPATH=. uvicorn backend.main:app --reload --port 8010
```

Development mode uses SQLite (`OPENTERMINALUI_SQLITE_URL`, default `sqlite:///data/openterminalui.db`) when `DATABASE_URL` is blank. A running Redis is optional in development; if `REDIS_URL` is unreachable the readiness check reports it.

### Frontend

```bash
cd frontend
npm ci
npm run dev        # http://localhost:5173
```

The Vite dev server proxies `/api` to `http://127.0.0.1:8010` by default. If your backend runs on another port, set `VITE_PROXY_TARGET`, for example `VITE_PROXY_TARGET=http://127.0.0.1:8000 npm run dev`.

### Ports

| What | Port |
|---|---|
| App via installer or Docker (backend + built UI) | 8000 |
| Vite dev server | 5173 |
| Backend behind the Vite proxy (default target) | 8010 |
| Playwright e2e: preview server / backend | 4173 / 8010 |
| Postgres (Docker, localhost only) | 5432 |

---

## First login and the admin account

There are no default credentials. The first admin is created from `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`:

- On normal startup, `scripts/seed_admin.py` creates the admin only if **no user exists yet** and a password is set. Otherwise it skips account creation.
- The installers and the Docker entrypoint run it automatically. Run it yourself with `make seed-admin`.
- The installer prints the credentials and they stay in `.env`. Change the password after the first login.

Logging in: open http://localhost:8000 (or http://localhost:5173 in dev). The root URL shows the landing page; the app itself is at `/login` and `/home`.

Other accounts:

- Self-registration (`/register`) is open in development and off in production unless `REGISTRATION_ENABLED=1`. The very first account can always be created.
- Registered accounts start with the `viewer` role. Only an admin can change roles.
- Admin-only actions include enabling plugins and editing provider keys in Settings.

### Recover a missing administrator

If the first user registered before seeding, the database can contain users but no administrator. Normal startup skips seeding in this case and warns when bootstrap credentials are configured.

Stop all app replicas and back up the database. Verify that the command will use the intended database. Set `BOOTSTRAP_ADMIN_EMAIL` to an unused address you control and `BOOTSTRAP_ADMIN_PASSWORD` to a new strong password in the deployment environment. Run this once from the project root with the backend environment active.

```bash
python scripts/seed_admin.py --recover-missing-admin
```

Run only one recovery process. It refuses to create an account if any administrator exists or the address is already in use. It never promotes an existing user or resets a password. Restart the app and sign in with the new account. Keep the recovery flag out of startup commands.

---

## Confirm a legacy paper portfolio's currency

Migration 0018 gave existing paper portfolios an INR label. If you operated a USD book before that migration, the label may be wrong. **This command only corrects a label.** It never converts cash, prices, fees or P&L. An amount of 20,000 stays 20,000.

Use this offline tool only for books known to predate migration 0018. A current INR label alone cannot establish that. Verify the original units using pre-upgrade records. Never infer the currency from an exchange, ticker or account location. For new portfolios, choose the base currency at creation.

1. Match the owner and portfolio IDs against pre-upgrade records. The signed-in owner's `GET /api/paper/portfolios` response includes portfolio IDs. Names can be duplicated.
2. Before correcting a label, pause every alert with a paper-order action targeting this portfolio, including one-shot alerts. Settle pending orders and resolve paper proposals. Reconcile bare symbols to explicit exchange listings separately. Typing a bare ticker cannot bind it to a quote source.
3. Back up the database, verify migrations are current and stop all application writers. Keep them stopped throughout preview, confirmation and verification. The transaction locks existing rows but cannot prevent all new proposals or alerts.
4. Choose the preview command for your installation. Run it from the repository root. Replace both example IDs and select the original currency, either `USD` or `INR`.

**Docker Compose**

Use the same Compose project and environment as the running installation. Keep PostgreSQL and Redis running. Stop the backend and any additional workers. Use a backend image built from the revision containing this script. The one-off command inherits the backend database configuration and replaces normal startup.

```bash
docker compose stop backend
docker compose run --rm --no-deps backend python scripts/confirm_paper_currency.py --owner-id OWNER_ID --portfolio-id BOOK_ID --currency USD
```

**Manual installation**

Activate the backend environment and verify that `DATABASE_URL` selects the intended database.

```bash
python scripts/confirm_paper_currency.py --owner-id OWNER_ID --portfolio-id BOOK_ID --currency USD
```

**Confirm and verify**

Check the name, creation date, balances, symbols, row counts and paused alert IDs. If the original currency is uncertain, stop. Otherwise repeat the preview command with `--apply` appended and type the exact phrase shown. An empty response cancels. Confirming INR records the decision without changing the label. Each book can be confirmed once.

Check the label and the `paper.legacy_currency_confirmed` audit entry before restarting, including after any interruption. If they disagree, keep writers stopped and investigate. Keep affected alerts paused across restart. For Compose, restart the stopped service with `docker compose start backend`. Before re-enabling an alert, verify its listing, quote currency and any required dated FX data. An alert dry run alone does not check fill requirements, and a rejected order can consume a one-shot trigger.

The tool refuses mismatched IDs, previously confirmed books, non-INR labels, unresolved orders and pending paper proposals that can affect this book. A USD correction also requires a reconciled single-fill, long-only history with explicit USD listings and no order metadata. If a book contains prior FX evidence, mixed units or incomplete history, leave it unchanged and reconcile it separately. This tool cannot infer historical exchange rates.

---

## Environment variables

All configuration lives in one repo-root `.env`, read by both the backend and Docker Compose. `make keys` (`scripts/setup-keys.sh`) walks through the API keys interactively. Admins can also view, test and update provider keys in **Settings > Data Providers**; some changes need a restart.

The tables below list the variables you are most likely to set. `.env.example` has the full list with comments.

### App and runtime

| Variable | Purpose |
|---|---|
| `OPENTERMINALUI_ENV` | `production` (default when unset) or `development`. Outside development, secrets are mandatory, SQLite is refused and auth cannot be disabled |
| `JWT_SECRET_KEY`, `CACHE_SIGNING_KEY` | Required secrets |
| `REDIS_PASSWORD`, `POSTGRES_PASSWORD`, `POSTGRES_USER`, `POSTGRES_DB` | Bundled Redis/Postgres credentials (Docker) |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | First admin account |
| `DATABASE_URL` | Database the app uses. Blank falls back to `OPENTERMINALUI_SQLITE_URL` (development only) |
| `REDIS_URL` | Redis for non-Docker runs |
| `OPENTERMINALUI_CORS_ORIGINS` | Allowed browser origins (default `http://localhost:5173,http://127.0.0.1:5173`) |
| `APP_PORT` | Host port for the installer and Compose (default 8000) |
| `RUN_MIGRATIONS`, `RUN_BACKGROUND_SERVICES`, `WEB_CONCURRENCY` | Scaling: run migrations and background services on exactly one replica |
| `LOG_LEVEL`, `LOG_FORMAT` | Logging (`json` by default, `text` for humans) |

### Market data providers (all optional)

| Variable | Unlocks |
|---|---|
| `FMP_API_KEY` | Financial Modeling Prep: US equities, fundamentals, earnings |
| `FINNHUB_API_KEY` | Finnhub: US real-time WebSocket ticks (`FINNHUB_WS_ENABLED`) |
| `ALPACA_API_KEY`, `ALPACA_SECRET_KEY` | Alpaca US market data (`ALPACA_FEED=iex` by default) |
| `FRED_API_KEY` | FRED macro and economic series |
| `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_ACCESS_TOKEN` | Zerodha Kite: NSE/BSE real-time and historical data |
| `FXMACRODATA_API_KEY` | FXMacroData; public USD data works without it |
| `ASSETFEED_API_KEY` | Only for the optional `unusual_mentions_detector` plugin (commented out in `.env.example`) |

See [Data Providers](Data-Providers) for routing and fallbacks.

### AI models (all optional)

| Variable | Purpose |
|---|---|
| `AGENT_PROVIDER` | `openrouter` (default), `openai`, `lmstudio`, `gemini`, `aimlapi`, `martllm`, `trustedrouter`, `aiapi_network`, `voight` or `infron` |
| `AGENT_MODEL`, `AGENT_FALLBACK_MODELS` | Primary model and OpenRouter fallbacks tried on 429/404 |
| `INFRON_MODEL` | For `AGENT_PROVIDER=infron`, use the full model ID (default `deepseek/deepseek-v4-flash`). The OpenRouter fallback chain does not apply. |
| `OPENROUTER_API_KEY` | OpenRouter (agent console and news emotion analysis) |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `AIMLAPI_API_KEY`, `MARTLLM_API_KEY`, `TRUSTEDROUTER_API_KEY`, `AIAPI_NETWORK_API_KEY`, `VOIGHT_API_KEY`, `INFRON_API_KEY` | Other hosted providers |
| `LM_STUDIO_BASE_URL`, `LM_STUDIO_MODEL`, `LM_STUDIO_ENABLED` | Local model through LM Studio |
| `AGENT_DEBATE_ENABLED` | Enables the multi-agent debate toggle in the console |

See [AI Agent](AI-Agent) for details.

---

## Verify the install

```bash
curl http://localhost:8000/health     # {"status":"ok"}  liveness
curl http://localhost:8000/ready      # database, Redis and market-data hub checks; 503 if not ready
```

In the manual dev setup use port 8010. In development mode the OpenAPI docs are at `/docs`; they are disabled in production.

Then log in and check:

- **Getting started** (from Home, or type `SETUP` in the GO bar, `Ctrl+G`) shows which providers are ready.
- **Data Quality** shows provider health and feed status.
- Quotes show a provenance label. `synthetic`, `delayed` or `cached` means you are not seeing live data for that symbol.

Docker logs: `docker compose logs -f backend`.

---

## Common issues

| Symptom | Cause and fix |
|---|---|
| Indian quotes stop being live each morning | Zerodha Kite access tokens expire daily. Generate a new one, update `KITE_ACCESS_TOKEN` and restart, or exchange a fresh request token through `POST /api/kite/auth/session`. Without a valid token, Indian data falls back and is labelled |
| NSE data missing, delayed or marked fallback | NSE may block automated requests, especially after heavy use or from cloud/container IPs. The app falls back to other sources and labels the result. This is usually not a bug |
| US fundamentals stop loading, `429` in logs | FMP rate or daily limits on the free tier. Wait for the limit to reset, reduce usage, or use a paid key |
| Indian data looks synthetic only in Docker | NSE, Kite or Finnhub can reject requests coming from the container's network. Data falls back to labelled sources. Compare with a local (non-Docker) run before treating it as a bug |
| `docker compose up` fails with "set JWT_SECRET_KEY..." | A required secret is blank in `.env`. Run `./install.sh` or set it with `openssl rand -hex 32` |
| Container exits with "OPENTERMINALUI_ENV is not set" | The entrypoint refuses to guess. Set `production`, or `development` for single-user use |
| "SQLite is refused" outside development | Production needs Postgres via `DATABASE_URL`. For a single-user Docker install on SQLite, set `OPENTERMINALUI_ENV=development` and `DATABASE_URL=sqlite:////data/openterminal.db` |
| Login fails on a fresh install | No admin was seeded because `BOOTSTRAP_ADMIN_PASSWORD` was blank. Set it and run `make seed-admin` (only works while no user exists) |
| "Registration is disabled" | Self-registration is off in production. Set `REGISTRATION_ENABLED=1` or create users as admin |
| Frontend dev server shows API errors | The backend is not on the proxy target. Run it on 8010 or set `VITE_PROXY_TARGET` |
| Agent console does nothing or errors | No AI provider is configured, or the chosen model is unavailable. Check `AGENT_PROVIDER` and its key. For Infron, set `INFRON_API_KEY` and check `INFRON_MODEL`. For OpenRouter, check `AGENT_MODEL` and `AGENT_FALLBACK_MODELS`. For local inference, point `LM_STUDIO_*` at a running server. |

Upgrading an older install: read [docs/UPGRADING-security-rehaul.md](https://github.com/Hitheshkaranth/OpenTerminalUI/blob/main/docs/UPGRADING-security-rehaul.md) first.
