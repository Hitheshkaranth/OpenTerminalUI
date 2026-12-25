# OpenTerminalUI

OpenTerminalUI is a self-hosted, open-source research terminal for equities, derivatives and quant work. It covers Indian (NSE/BSE) and US (NYSE/NASDAQ) markets plus F&O, commodities, forex, crypto, ETFs, bonds and mutual funds, behind a keyboard-first browser interface. It is MIT-licensed and runs on your own machine or server.

It is a research and analysis tool. Trading features are simulated (paper trading); the app does not place live broker orders.

- Repository: https://github.com/Hitheshkaranth/OpenTerminalUI
- Releases: https://github.com/Hitheshkaranth/OpenTerminalUI/releases

---

## Highlights

| Area | What it does |
|---|---|
| **Security Hub** | One page per company: snapshot, interactive chart, key ratios, financials, news, ownership, estimates, peers, insiders and filings tabs |
| **Filings Intelligence** | Imports SEC and NSE filings (or an uploaded PDF), scores growth engines and headwinds, and backs every finding with a verbatim quote, document and page |
| **AI research agent** | A tool-using console (`Ctrl+J`) that researches and analyses whether a stock is worth buying, with sources. Includes a bull/bear debate mode and Strategy Lab. Also exposed as an authenticated MCP server |
| **Research dossiers** | Private theses with evidence, assumptions, revision history and revocable read-only share links |
| **Charts and screener** | Multi-timeframe charts with indicators and drawing tools; a screener with presets and a formula engine |
| **F&O and quant** | Option chain with Greeks, strategy builder, OI/PCR; backtesting, Model Lab, Portfolio Lab, risk analytics |
| **Paper trading** | Simulated portfolios and orders with slippage and risk limits. No live orders |
| **Plugins** | Trusted Python plugins that receive live ticks and closed bars. See [Plugins](Plugins) |
| **Honest data** | Quotes carry provenance (`live`, `delayed`, `cached`, `synthetic`); fallbacks and simulated results are labelled in the UI |
| **English / 中文** | The interface switches between English and Simplified Chinese. See [Language](Language) |

---

## Quick start

```bash
git clone https://github.com/Hitheshkaranth/OpenTerminalUI.git
cd OpenTerminalUI
./install.sh          # macOS / Linux / WSL   (Windows PowerShell: ./install.ps1)
```

The installer creates `.env` with generated secrets, seeds an admin account, uses Docker if a running Docker daemon is found (otherwise a local Python + Node setup), and prints the login at the end. The app is then at http://localhost:8000.

All market-data and AI keys are optional. See [Getting Started](Getting-Started) for Docker by hand, manual development setup and environment variables.

---

## Tech stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.11, FastAPI 0.135, SQLAlchemy 2.0, Alembic, APScheduler, pandas, uvicorn |
| **Frontend** | React 18, TypeScript 5.8, Vite 6, Tailwind CSS 3, Zustand 5, TanStack Query 5, React Router 7 |
| **Charts** | Lightweight Charts 5, Recharts, Nivo |
| **Storage** | PostgreSQL 16 (Docker and production), SQLite (development only), Redis 7 |
| **Testing** | pytest, Vitest, Playwright |
| **Data sources** | yfinance, FMP, Finnhub, Alpaca, FRED, Zerodha Kite, nsepython / nsetools, SEC filings |
| **AI providers** | OpenRouter, OpenAI, Gemini, AI/ML API, LM Studio (local) |

Node 22.12 or newer is required for the frontend (`engines` in `frontend/package.json`).

---

## Wiki pages

| Page | Contents |
|---|---|
| [Home](Home) | This page |
| [Getting Started](Getting-Started) | Install, first login, configuration, troubleshooting |
| [Features](Features) | Feature reference by area |
| [Architecture](Architecture) | System design, data flow, code layout |
| [Data Providers](Data-Providers) | Providers, fallbacks, provenance labels, limits |
| [AI Agent](AI-Agent) | The research agent, models, debate mode, MCP server |
| [Plugins](Plugins) | Writing, enabling and testing plugins |
| [Language](Language) | English and Simplified Chinese interface |
| [Contributing](Contributing) | Dev setup, tests, CI gates, conventions |
| [Roadmap](Roadmap) | Planned work |

---

## License

MIT. See [LICENSE](https://github.com/Hitheshkaranth/OpenTerminalUI/blob/main/LICENSE).
