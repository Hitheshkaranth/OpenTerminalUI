# OpenTerminalUI installation

The full guide, including manual development setup and environment variables, is in the wiki: [Getting Started](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Getting-Started).

## 1) Clone

```bash
git clone https://github.com/Hitheshkaranth/OpenTerminalUI.git
cd OpenTerminalUI
```

## 2) Install and start

The installer creates `.env` with generated secrets, seeds an admin account, uses Docker when a Docker daemon is running (otherwise a local Python + Node setup) and prints your login.

macOS/Linux:

```bash
./install.sh
```

Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

## 3) Open

- App: `http://127.0.0.1:8000`
- Health: `http://127.0.0.1:8000/health` and readiness: `http://127.0.0.1:8000/ready`
- API docs: `http://127.0.0.1:8000/docs` (development mode only; hidden in production)

## Restarting with Docker later

Once `.env` has its secrets, start the stack again with:

```bash
docker compose up -d --build        # or: sh ./scripts/docker-up.sh [--port 8010]
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\docker-up.ps1 [-Port 8010]
```

The stack always runs the app, Postgres and a password-protected Redis. There are no optional profiles to enable.

## Required settings

An empty `OPENTERMINALUI_ENV` means production: `JWT_SECRET_KEY`, `CACHE_SIGNING_KEY`, `REDIS_PASSWORD` and `POSTGRES_PASSWORD` must be set, SQLite is refused and self-registration is off. The installers fill in blank secrets and never overwrite values you set. For a local single-user install, use `OPENTERMINALUI_ENV=development`.

Upgrading an install from before 1.0.0? Read [UPGRADING-security-rehaul.md](UPGRADING-security-rehaul.md) first.

## Common issues

- Docker not running: start Docker Desktop and wait until the engine is ready.
- `docker compose` not found: install or update Docker (Compose v2 is required).
- `set POSTGRES_PASSWORD in .env` or a similar error: a required secret is empty. Run the installer once, or set it with `openssl rand -hex 32`.
- Port `8000` already in use: use `--port 8010` / `-Port 8010`.
- Indian data looks synthetic in Docker: NSE often blocks container and cloud IPs. The fallback data is labelled in the UI.
