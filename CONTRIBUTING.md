# Contributing to OpenTerminalUI

Thank you for contributing. The full guide lives in the wiki: [Contributing](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Contributing).

## Development setup

Requirements: Python 3.11+, Node.js 22.12+ (see `frontend/package.json` engines).

### Backend

```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt -r backend/requirements-dev.txt
cp .env.example .env        # set OPENTERMINALUI_ENV=development for local use
PYTHONPATH=. uvicorn backend.main:app --reload --port 8010
```

### Frontend

```bash
cd frontend
npm ci
npm run dev                 # http://localhost:5173, proxies /api to 127.0.0.1:8010
```

Set `VITE_PROXY_TARGET` if your backend runs elsewhere.

## Checks to run before a PR

```bash
PYTHONPATH=. python -m pytest backend/tests -q   # backend
cd frontend && npx tsc -b && npm test            # types + Vitest
cd frontend && npm run test:e2e                  # Playwright (optional locally, runs in CI)
```

CI (`.github/workflows/ci.yml`) also checks that the version in `frontend/package.json`, the backend settings and the README badge agree (`scripts/check_version_sync.py`).

## Conventions

- **Language:** every new user-visible string goes through `useT()` / `t()` and needs a Simplified Chinese entry in `frontend/src/i18n/locales/zh/`.
- **No fabricated data:** when a provider has nothing, show a labelled empty, delayed, cached or synthetic state. Never fill in plausible-looking numbers.
- **No `eval()`/`exec()` on user input:** screener and formula expressions use the AST-based parsers.
- **AI agent:** it analyses; it does not place or confirm trades. Keep features and copy consistent with that.
- **Tests:** include a focused test for every behaviour change or bug fix.
- Never commit secrets or `.env`.

## Branches and pull requests

1. Branch from `main`: `feat/<scope>-<short-name>` or `fix/<scope>-<short-name>`.
2. Keep pull requests focused, describe what you verified, and include screenshots for UI changes (English and 中文 if text changed).
3. Plugins: see the wiki [Plugins](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Plugins) guide. Plugins that call external services must stay silent without their key and mock HTTP in tests.
