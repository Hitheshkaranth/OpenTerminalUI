# Contributing

Contributions are welcome: bug fixes, new data providers, plugins, translations and features. This page explains how to set up a dev environment, run the tests CI runs, and follow the project's conventions. The short version also lives in [CONTRIBUTING.md](https://github.com/Hitheshkaranth/OpenTerminalUI/blob/main/CONTRIBUTING.md) in the repository.

---

## Development setup

Requirements: Python 3.11, Node 22.12+ with npm, git. Docker is optional.

```bash
git clone https://github.com/Hitheshkaranth/OpenTerminalUI.git
cd OpenTerminalUI

# Backend
python3.11 -m venv .venv
source .venv/bin/activate                    # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt   # runtime deps + pytest tooling
cp .env.example .env                         # set OPENTERMINALUI_ENV=development and the secrets
PYTHONPATH=. alembic -c backend/alembic.ini upgrade head
PYTHONPATH=. python scripts/seed_admin.py
PYTHONPATH=. uvicorn backend.main:app --reload --port 8010

# Frontend (second terminal)
cd frontend
npm ci
npm run dev                                  # http://localhost:5173, proxies /api to :8010
```

See [Getting Started](Getting-Started) for environment variables and ports. Data-provider and AI keys are optional for development.

---

## Running tests

### Backend (pytest)

Run from the repo root with `PYTHONPATH=.`:

```bash
PYTHONPATH=. pytest backend/tests -q
PYTHONPATH=. pytest backend/tests/test_plugin_runtime.py -q          # one file
PYTHONPATH=. pytest backend/tests -q --cov=backend --cov-fail-under=45  # as CI does
```

Tests must not need real API keys or network access. Mock HTTP calls and providers.

### Frontend (type check + Vitest)

```bash
cd frontend
npx tsc -b          # type check (also part of npm run build)
npx vitest run      # unit tests, same as npm test
npm run build       # tsc -b + vite build + landing page copy
```

### End-to-end (Playwright)

```bash
cd frontend
npx playwright install chromium   # first time only
npm run test:e2e
```

`playwright.config.ts` (repo root) starts its own backend on port 8010 (development mode, SQLite at `data/playwright-e2e.db`) and builds and serves the frontend on port 4173. It reuses servers that are already running on those ports. Specs live in `frontend/tests/e2e/`.

### Make targets

| Target | Does |
|---|---|
| `make setup` | Creates `backend/.venv`, installs dev requirements, runs `npm install` |
| `make test-backend` | `compileall` + `pytest -q` in `backend/` |
| `make build-frontend` | `npm run build` |
| `make gate` | `test-backend` + `build-frontend` |

`make gate` does not run Vitest or Playwright. Run those as well before opening a PR.

---

## CI gates

`.github/workflows/ci.yml` runs on pushes and pull requests to `main` (Ubuntu 24.04, Python 3.11, Node 22). Every step must pass:

| Step | Command |
|---|---|
| Version sync | `python3 scripts/check_version_sync.py`: app version must match in `frontend/src/utils/constants.ts`, `backend/config/settings.py`, `backend/config/settings.yaml`, the README badge and the landing pages |
| Migrations | `alembic -c backend/alembic.ini upgrade head` on a fresh SQLite database |
| Compile | `python -m compileall backend` |
| Backend tests | `PYTHONPATH=. pytest backend/tests -q --cov=backend --cov-fail-under=45` |
| Frontend build | `npm ci && npm run build` (includes `tsc -b`) |
| Frontend unit tests | `npx vitest run` |
| E2E smoke | `npx playwright install --with-deps chromium`, then `npm run test:e2e` |

On pull requests a follow-up job comments the backend coverage percentage.

If you change the version in one place, change it in all of them or the version-sync step fails. New database models need an Alembic migration that applies cleanly from an empty database.

---

## Conventions

### Translations (English and Simplified Chinese)

The UI is translated with a small in-house system in `frontend/src/i18n/`. The English text is the lookup key.

- Every new user-visible string goes through `t()`. In components use the hook: `const t = useT();` then `t("Run backtest")`. Outside React, import `t` from `frontend/src/i18n`.
- Use `{name}` placeholders for values: `t("Search {market} symbol", { market })`. Do not build sentences by concatenating translated fragments.
- Add a Simplified Chinese entry for every new string in `frontend/src/i18n/locales/zh/` (or the core dictionary in `locales/zh.ts`), keyed by the exact English text. Keep placeholders unchanged.
- Tickers, exchange codes, currency codes, company names and market data stay untranslated.
- A missing entry falls back to English, so nothing breaks, but PRs should not add untranslated strings.

See [Language](Language) for how users switch languages.

### Screener and formula input

Screener queries and custom formulas are parsed with Python's `ast` module and only allowed fields, functions and operators are accepted (see `backend/screener/parser.py` and `backend/core/formula_engine.py`). Never pass user input to `eval()` or `exec()`. If you extend the query language, extend the AST validation and add tests for rejected input.

### No fabricated data

- Never show made-up numbers as real. If data is missing, leave it blank and say why, or show an explicit "unavailable" state.
- Fallback, delayed, cached and synthetic data must carry its provenance label. Simulated backtests and paper trades must be marked as simulated.
- Do not hard-code sample prices, fundamentals or results into production code paths.

### AI agent

The agent researches and analyses. Do not add features or copy that present it as placing or confirming real trades. Any portfolio action it proposes works on paper portfolios only and needs user confirmation.

### Plugins

Plugins are trusted Python code with no sandbox. Follow the layout of `plugins/examples/unusual_volume_detector/`, keep hooks under the 2-second timeout, and mock network calls in tests (see `backend/tests/test_plugin_runtime.py`). See [Plugins](Plugins).

### General

- Keep PRs focused. Separate refactors from behaviour changes.
- Add or update tests for behaviour changes.
- Never commit `.env`, API keys, tokens, local databases or caches.
- Branch names: `feat/<scope>-<short-name>` or `fix/<scope>-<short-name>`.

---

## Pull request checklist

- [ ] Branch from `main`; the PR targets `main`
- [ ] `PYTHONPATH=. pytest backend/tests -q` passes
- [ ] `cd frontend && npx tsc -b && npx vitest run` passes
- [ ] `npm run test:e2e` passes if you touched UI flows
- [ ] New UI strings use `t()` / `useT()` and have a `zh` entry
- [ ] Missing or non-live data is labelled, not invented
- [ ] Schema changes include an Alembic migration
- [ ] New environment variables are documented in `.env.example`
- [ ] No secrets or local data files in the diff
- [ ] Docs updated (README or this wiki) if behaviour changed

Bug reports and feature requests: use the issue templates on [GitHub Issues](https://github.com/Hitheshkaranth/OpenTerminalUI/issues).
