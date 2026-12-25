<div align="center">

<img src="assets/logo.png" alt="OpenTerminalUI" width="420" />

### The open-source research terminal for equities, derivatives and quant work

Bloomberg-style workflows, primary-document intelligence and a tool-using AI analyst, self-hosted on your own hardware.

<p>
  <img src="https://img.shields.io/badge/version-0.9.0-0f172a" alt="Version 0.9.0" />
  <img src="https://img.shields.io/badge/python-3.11-3776AB?logo=python&logoColor=white" alt="Python 3.11" />
  <img src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React_18-TypeScript-61DAFB?logo=react&logoColor=black" alt="React 18 + TypeScript" />
  <img src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/LLM-OpenRouter_|_LM_Studio_|_vLLM-ff6b00" alt="LLM providers" />
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License" />
</p>

<p>
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-feature-tour"><b>Feature tour</b></a> ·
  <a href="#-what-you-can-do-with-it"><b>Workflows</b></a> ·
  <a href="#-architecture"><b>Architecture</b></a> ·
  <a href="#-ai-models"><b>AI models</b></a> ·
  <a href="#-language--语言"><b>中文</b></a> ·
  <a href="https://hitheshkaranth.github.io/OpenTerminalUI/"><b>Website</b></a>
</p>

<img src="assets/readme/dashboard.jpg" alt="OpenTerminalUI market overview: indices, research workflows, ideas radar, movers, theme leaders" width="100%" />

</div>

---

## Why OpenTerminalUI

Most retail tools stop at price charts and ratios. OpenTerminalUI is built for the research that actually moves a position: reading what a company filed, tracking what management promised, mapping who it sells to and buys from, and testing an idea before money goes in.

- **One terminal, many markets.** NSE / BSE, NYSE / NASDAQ, F&O, commodities, forex, crypto (including Nano / XNO), ETFs, bonds and mutual funds, behind a keyboard-first shell (`Ctrl+G` GO bar, `Ctrl+K` palette, `Ctrl+J` agent).
- **Evidence, not vibes.** Filings Intelligence reads 10-Ks, 10-Qs, earnings releases, annual reports and concall transcripts, and every growth engine or headwind it reports carries a verbatim, verified quote with document and page.
- **An analyst that uses tools.** The AI agent combines market and research tools with reviewable action proposals. Runs retain evidence, support cancellation and reconnect/resume, and export their recorded tool results. Portfolio actions operate on paper portfolios and require confirmation.
- **Research that persists.** Private dossiers connect theses, evidence, revision history, filing-change monitoring and frozen-data experiments. Share revocable read-only snapshots or export evidence for review.
- **A workspace you can adapt.** Import/export layouts, undo changes, link symbol/date/currency context, pin agent artifacts, and adjust density and text size. See the [research workspace upgrade guide](docs/RESEARCH_WORKSPACE_UPGRADE.md) for capabilities and limits.
- **Honest data.** Every quote carries provenance (`live / delayed / cached / synthetic`), blank metrics say why they are blank, and synthetic fallbacks are labelled, never passed off as real.
- **English or 中文.** The whole interface switches between English and Simplified Chinese instantly, with no reload. Use the footer selector, the `中文/EN` button in the top bar, or the **Language** field in your profile or Settings. Market data, tickers, company names, news and AI answers stay in their source language.
- **Yours.** MIT-licensed, self-hosted, works offline-first with free data sources, and runs AI on a local model if you prefer.

---

## 🧭 Feature tour

> Screenshots are captured from the running app using `scripts/capture_readme.mjs` and browser verification. The Apple and MTAR research examples below use published historical data; they are not current investment recommendations.

### Daily research review

Open **Getting started** from Home or enter `SETUP` to check provider readiness, choose a research goal and create a personal watchlist. **Watchlists → Import symbols** previews TXT/CSV rows and exchange-qualified TradingView TXT entries, identifies duplicates and invalid rows, and saves only after confirmation. Watchlists also support remembered sorting and keyboard row traversal. **Data Quality** now separates provider health, observed feeds and venue-specific session assumptions. See the [second-wave feature analysis](docs/TERMINAL_ADOPTION_WAVE2_ANALYSIS.md) and [validation report](docs/TERMINAL_ADOPTION_WAVE2_QC.md).

Open **Workflows** from quick access, Home, or the `FLOW` / `WORKFLOWS` command for eight guided paths and 36 searchable tools. Filter by purpose, bookmark workflows, and carry symbol context into compatible tools. Current-tool favorites are shared with the sidebar and saved in this browser. See the [competitive research and feature roadmap](docs/TERMINAL_COMPETITIVE_ANALYSIS.md) and [validation report](docs/TERMINAL_UPGRADE_QC.md).

Open **Today** to review thesis changes and scheduled screen entries/exits, inspect cited evidence, acknowledge or snooze events, and explore shared portfolio relationships. Dossiers now support measurable assumptions, frozen earnings expectations, optional daily SEC/NSE ingestion and dataset preflight for exploratory or point-in-time experiments. See the [research review workflow guide](docs/RESEARCH_REVIEW_WORKFLOWS.md) for setup, supported behavior and data-coverage limits.

<img src="assets/readme/mtar-threshold-chart.png" alt="Live MTAR thesis chart comparing a 20 percent illustrative EBITDA margin threshold with the previous 12.5 percent and latest recorded 23 percent observations" width="100%" />

**MTAR thesis comparison:** sourced Q2/Q3 FY2026 EBITDA margins from [MTAR's January 2026 investor presentation](https://mtar.in/wp-content/uploads/2026/01/Investors-Presentation-31.12.2025.pdf), page 10. The 20% threshold is an illustrative research rule, not management guidance. Each metric retains its own labelled scale and units.

### Company research dossiers

Keep a company thesis, assumptions, catalysts and invalidation conditions alongside the evidence. Company logos, names, tickers, exchanges and sector metadata make each dossier recognizable, with direct links to the company overview and website. Missing logos fall back to the ticker.

<img src="assets/readme/research-dossiers.png" alt="Apple research dossier with company logo, NASDAQ identity, investment thesis and saved research navigation" width="100%" />

Supporting, opposing and neutral evidence retain source links and publication dates. Search ingested filings, attach passages, review revision history, and check for new source changes without duplicating prior observations. Read-only sharing uses revocable, frozen snapshots.

<table>
  <tr>
    <td width="74%"><img src="assets/readme/research-evidence.png" alt="Apple financial evidence showing services growth, Greater China exposure, source links and publication dates" /></td>
    <td width="26%"><img src="assets/readme/research-mobile.png" alt="Mobile research dossier showing Apple identity, company links and thesis controls" /></td>
  </tr>
  <tr>
    <td><b>Source-backed research</b>: evidence from Apple's official statements, with each claim's relationship to the thesis visible.</td>
    <td><b>Mobile review</b>: company identity, research actions and readable thesis content.</td>
  </tr>
</table>

Frozen-data experiments display training and validation results, simulation costs and source provenance, with deterministic replay for supported SMA inputs. Historical availability is validated rather than guessed. See the [real-data validation report](docs/REAL_DATA_VALIDATION.md) and [research workspace guide](docs/RESEARCH_WORKSPACE_UPGRADE.md) for tested behavior and current limits.

<img src="assets/readme/mtar-experiment-charts.png" alt="Live MTAR experiment showing training and validation return and drawdown comparisons, a validation return curve, period and measure controls, and an observation slider" width="100%" />

**MTAR experiment charts:** an exploratory SMA 20/50 simulation using 248 historical MTARTECH.NS daily price rows from Yahoo Finance (October 2025–October 2026). Switch between return and drawdown, compare training with validation, and inspect individual saved observations. Historical data availability is unknown, so this example is not labelled point-in-time verified; results are simulated, not actual portfolio returns.

### Security Hub

A single page per company: DES-style snapshot, interactive price chart with range tabs and hover readout, key ratios, filings signals, reverse DCF and catalyst conviction, with tabs for financials, chart, news, ownership, estimates, peers, ESG, tape, insiders and filings.

<img src="assets/readme/security-hub.jpg" alt="Security Hub overview for NVDA" width="100%" />

### Filings Intelligence: RAG over company reports

Import a company's primary documents (SEC 10-K / 10-Q / 8-K earnings releases for US listings; annual reports, concall transcripts, investor presentations, order-win and USFDA announcements from NSE) or upload a PDF. The pipeline scores **21 drivers**: growth engines such as order book, new client wins, capacity expansion, approvals and guidance raises, and headwinds such as client concentration, margin pressure, regulatory action and guidance cuts. Every finding is backed by a quote that must appear verbatim in the source, with document and page. You can also ask free-form questions and get cited answers, read concall summaries, and track management guidance over time.

<table>
  <tr>
    <td width="50%"><img src="assets/readme/filings-intelligence.jpg" alt="Growth engines and headwinds with verified quotes for NVDA" /></td>
    <td width="50%"><img src="assets/readme/ai-briefing.jpg" alt="AI investment briefing for AAPL with bull case, bear case and key risks" /></td>
  </tr>
  <tr>
    <td><b>Growth engines vs headwinds</b>: scored drivers, each claim linked to its filing quote and page.</td>
    <td><b>AI investment briefing</b>: a balanced bull / bear / risks read built from fundamentals and live headlines.</td>
  </tr>
</table>

### Business research pack

Tijori-style company research, blended into the Security Hub: operating KPIs extracted from filings and charted over time, revenue mix and market share, a supplier → company → customer **value chain** with every link cited, competitors, raw-material exposure, and a reverse DCF that shows the growth the current price implies.

<table>
  <tr>
    <td width="50%"><img src="assets/readme/business-metrics.jpg" alt="Operating KPIs extracted from MSFT filings" /></td>
    <td width="50%"><img src="assets/readme/value-chain.jpg" alt="NVDA value chain: TSMC, Samsung, SK Hynix, Micron and assemblers, each cited to the 10-K" /></td>
  </tr>
  <tr>
    <td><b>Operating KPIs</b> pulled from filings with quote-level citations (MSFT).</td>
    <td><b>Value chain</b>: NVDA's foundry, memory and assembly suppliers from its 10-K, resolved to listed tickers where they exist.</td>
  </tr>
</table>

### AI research agent

A slide-over console (`Ctrl+J`) that researches on demand. It picks tools, fetches data, and writes the answer from the results, rendering snapshots and tables as cards. Modes include **multi-agent debate** (analyst team → bull vs bear → portfolio-manager decision), **Strategy Lab** (train → tune → test a frozen SMA winner on a chronological holdout), **screen membership** and **ensemble** analysis. The same tool registry is exposed as an authenticated **MCP server** for Claude Code, Claude Desktop and other MCP clients.

<img src="assets/readme/agent.jpg" alt="AI agent comparing MSFT and GOOGL using live tool calls" width="100%" />

**Size a paper trade before proposing it.** Supply a hypothetical stop and the agent estimates an incremental long-buy allowance from marked portfolio equity, available cash, concentration and stop-risk limits. A zero allowance means no additional shares fit. Research and sizing requests do not authorize an order proposal; agent actions still require confirmation.

**Enforce saved paper risk limits.** Open **Paper risk limits** in the console to enable concentration, stop-risk, quote-age and price-drift checks. Limits apply to agent and manual paper orders, repeat at confirmation and delayed fills, and account for reserved capacity. Atomic rebalances check their buy stops and portfolio exposure; foreign quotes require dated FX conversion into the paper book's base currency.

<img src="assets/readme/agent-paper-risk-limits.png" alt="Current agent console with paper risk enforcement enabled, position and stop-risk budgets, quote limits and pending-capacity rules" width="640" />

**Research with a historical cutoff.** Historical threads restrict tools to cutoff-eligible filings, verified news and released fundamentals. Current notes and incompatible modes are disabled so they cannot silently enter the historical evidence. Start a new thread to change its cutoff.

<img src="assets/readme/agent-historical-evidence.png" alt="Agent console with a historical evidence cutoff and incompatible analysis modes disabled" width="640" />

**Keep strategy testing separate from tuning.** Strategy Lab freezes the selected SMA strategy before chronological holdout and expanding walk-forward tests, and persists repeated-test accounting. Ensemble outcomes settle at their stated horizon. These are simulated research results, not actual investment returns.

<img src="assets/readme/paper-risk-order-entry.png" alt="Paper order entry showing the USD ledger, order-trigger price and a separate hypothetical risk-stop field" width="100%" />

**Paper order entry:** the order trigger and hypothetical risk stop are separate inputs. A hypothetical stop supports sizing and risk checks; it does not place a protective stop order or guarantee a fill price. The three feature screenshots above use the current UI with illustrative, mocked API responses; no order was submitted.

Frozen-evidence model evaluation records actual tool calls, final responses, latency and reported billing, with provider checks, bounded recovery and preserved failures. See the [evaluation guide](backend/evaluation/README.md), [live-model results and remaining limitations](docs/live-model-evaluation-fixes.md), [roadmap implementation](docs/agent-roadmap-implementation.md) and [competitive comparison](docs/agent-competitive-analysis.md).

### Markets, charts and discovery

<table>
  <tr>
    <td width="50%"><img src="assets/readme/chart.jpg" alt="TSLA candlestick chart with indicators" /></td>
    <td width="50%"><img src="assets/readme/screener.jpg" alt="Screener with guru presets and multi-market scan" /></td>
  </tr>
  <tr>
    <td><b>Charting</b>: candles, indicators, drawing tools, multi-timeframe, replay, compare and multi-pane workstations.</td>
    <td><b>Screener</b>: guru and thematic presets, a formula engine, filings-based fields and 15+ visualisations.</td>
  </tr>
  <tr>
    <td><img src="assets/readme/heatmap.jpg" alt="Market heatmap by sector and market cap" /></td>
    <td><img src="assets/readme/themes.jpg" alt="Thematic indices vs benchmark" /></td>
  </tr>
  <tr>
    <td><b>Heatmap</b>: sector and market-cap map of the session, with drill-down and top movers.</td>
    <td><b>Thematic indices</b>: 18 investable themes (defence, railways, EMS, AI semis, GLP-1…) against a benchmark.</td>
  </tr>
</table>

### Derivatives, quant and cross-asset

<table>
  <tr>
    <td width="50%"><img src="assets/readme/options-strategy.jpg" alt="Options strategy builder with payoff" /></td>
    <td width="50%"><img src="assets/readme/backtesting.jpg" alt="Backtesting control deck with performance summary" /></td>
  </tr>
  <tr>
    <td><b>F&amp;O</b>: option chain with Greeks, multi-leg strategy builder, OI and PCR analysis, options flow, futures term structure, expiry calendar.</td>
    <td><b>Backtesting</b>: 16+ strategy templates, realistic execution costs, walk-forward, Monte Carlo, Model Lab and Portfolio Lab.</td>
  </tr>
  <tr>
    <td><img src="assets/readme/commodities.jpg" alt="Commodities terminal with crude oil snapshot and term structure" /></td>
    <td><img src="assets/readme/crypto.jpg" alt="Crypto command center" /></td>
  </tr>
  <tr>
    <td><b>Commodities</b>: energy, metals and agriculture with curves, seasonality, and the listed companies each move hurts or helps.</td>
    <td><b>Crypto</b>: market board, movers, sectors, DeFi, derivatives and correlation. Covers the majors plus Nano (<code>XNO-USD</code>), with live quotes, search and daily history.</td>
  </tr>
</table>

### Workspaces

<table>
  <tr>
    <td width="50%"><img src="assets/readme/mission-control.jpg" alt="Mission control trading desk" /></td>
    <td width="50%"><img src="assets/readme/launchpad.jpg" alt="Launchpad multi-panel workspace" /></td>
  </tr>
  <tr>
    <td><b>Mission control</b>: workspace presets for Trader, Quant, PM, Risk and Ops desks.</td>
    <td><b>Launchpad</b>: drag-and-drop panels (charts, order book, news, alerts, AI research) with pop-outs and saved layouts.</td>
  </tr>
</table>

<details>
<summary><b>Everything else in the box</b></summary>

| Area | What's included |
|---|---|
| **Portfolio & trading** | Multi-portfolio holdings, Zerodha Kite / CSV import (Zerodha, Groww, generic), allocation and attribution, paper trading with slippage and TCA, trade journal, position sizer, shadow account |
| **Risk** | VaR / CVaR, EWMA volatility, PCA factor exposures, stress scenarios (GFC, COVID, rate shock…), correlation regimes and clustering, exposure heatmaps |
| **Quant research** | Factor dashboard, Alpha Zoo, statistical lab, pair-trading lab, research autopilot, strategy export (Pine / MQL5), model governance |
| **Monitoring** | Ideas board (order wins, capex, approvals, insider and bulk deals), filings watch alerts, results tracker with QoQ / YoY scorecards, earnings calendar, intelligence timeline, events hub |
| **Alerts** | Multi-condition rules with actions on trigger (paper order, watchlist, webhook), delivery to in-app / email / Slack / Telegram / webhook |
| **Macro & fixed income** | Economic calendar, yield curve with inversion detection, bond analytics, forex with central-bank monitor, ETF and mutual fund analytics |
| **Operations** | OMS with restricted lists and audit trail, ops dashboard with kill switches, data-quality console, provider status row |
| **Extensibility** | Plugin system, sandboxed Python scripting, OpenScript custom indicators, saved views, MCP server |

</details>

---

## 🛠 What you can do with it

| Goal | How |
|---|---|
| **Find what's driving a company** | Security Hub → **Filings** → *Fetch* (SEC / NSE) → *Analyze*: scored growth engines and headwinds, each with its source quote |
| **Check management's track record** | **Guidance tracker** compares what was promised quarter over quarter; **concall summaries** give the takeaways with quotes |
| **Ask a question of the filings** | *Ask the filings*: "What did they say about capacity and capex?" gets a cited answer |
| **Map a company's ecosystem** | **Peers → Value chain**: customers and suppliers from filings, resolved to tickers, plus competitors and raw materials |
| **Know when a commodity move matters** | **Commodities → Linked companies**: who gains and who loses when crude, steel or copper moves |
| **Get a second opinion** | Agent console: "Is NVDA above its 52-week midpoint, and how does its P/E compare with AMD?" Or run a **debate** for a bull / bear / PM decision |
| **Size a paper trade** | Ask the agent for an estimate with a symbol, paper portfolio and hypothetical stop; review the allowance before requesting an order proposal |
| **Enforce paper risk limits** | Agent console → **Paper risk limits** → enable and save position, stop-risk and quote limits for agent and manual paper orders |
| **Research as of a date** | Start a new agent thread, set **Evidence cutoff (UTC)** and use only the available cutoff-eligible sources |
| **Generate ideas** | Ideas board, guru screens, thematic indices, hotlists, and filings-based screener fields (e.g. strong order-book signal) |
| **Test before you trade** | Backtest a strategy, validate it walk-forward and with Monte Carlo, then paper trade it |
| **Watch for change** | Filings watch flags new warning letters, guidance cuts or big order wins; alerts fire actions automatically |

---

## 🧱 Architecture

```mermaid
flowchart LR
  subgraph Client["Browser (React 18 + TypeScript + Vite)"]
    UI["Terminal shell<br/>GO bar · palette · workspaces"]
    Pages["100+ screens<br/>Security Hub · F&O · Quant · Risk"]
    AgentUI["Agent console<br/>SSE stream"]
  end

  subgraph API["FastAPI backend"]
    Routes["80+ route modules<br/>JWT auth · REST · WebSocket"]
    Agent["Agent orchestrator<br/>40+ tools · debate · Strategy Lab"]
    MCP["MCP server<br/>stdio / HTTP"]
    Filings["Filings Intelligence<br/>parse · TF-IDF retrieve · LLM extract · verify"]
    Research["Research pack<br/>KPIs · value chain · themes · results · ideas"]
    Engines["Engines<br/>screener · backtest · risk · alerts · OMS"]
    Fetcher["Unified fetcher<br/>provider waterfall + provenance"]
  end

  subgraph Data["Data & models"]
    Providers["Kite · Yahoo · FMP · Finnhub<br/>NSE · SEC EDGAR · FRED"]
    LLM["LLM gateway<br/>OpenRouter · OpenAI · Gemini<br/>LM Studio / vLLM (local)"]
    Store[("SQLite / PostgreSQL<br/>Redis cache + pub/sub")]
  end

  UI --> Routes
  Pages --> Routes
  AgentUI --> Agent
  Routes --> Engines & Research & Filings
  Agent --> Fetcher & Filings & Engines
  MCP --> Agent
  Engines --> Fetcher
  Research --> Filings & Fetcher
  Fetcher --> Providers
  Filings --> LLM
  Agent --> LLM
  Research --> LLM
  Routes --> Store
  Fetcher --> Store
```

**How a request flows.** The React client calls `/api/*` over REST (and WebSockets for live quotes). Market data goes through the **unified fetcher**: L1 SQLite cache → L2 Redis → primary provider → fallback provider, with the serving source recorded as provenance on every response. AI features call one LLM gateway, so swapping OpenRouter for a local model is a configuration change, not a code change.

**Filings Intelligence pipeline**

```mermaid
flowchart LR
  A["Import<br/>SEC · NSE · upload"] --> B["Parse<br/>PDF / HTML / iXBRL<br/>page-aware"]
  B --> C["Chunk<br/>~1.2k chars<br/>+ section heading"]
  C --> D["Index<br/>per-symbol TF-IDF<br/>+ keyword boost"]
  D --> E["Retrieve<br/>top chunks per driver"]
  E --> F["Extract<br/>LLM, strict JSON<br/>(lexical fallback)"]
  F --> G{"Verify<br/>quote in source?"}
  G -- yes --> H["Score<br/>growth vs headwind"]
  G -- no --> X["Dropped"]
```

A finding survives only if its quote is found in the cited chunk (exact, or ≥85% token overlap with every number matching verbatim), and only if the model marks it as supporting the driver. Without an LLM, a lexical extractor still works, with results flagged as lower-confidence keyword matches.

<details>
<summary><b>Tech stack</b></summary>

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, Zustand, lightweight-charts v5, Recharts, Three.js, Libraries.dev effects (thinking-orbs, border-beam, bot-avatars) |
| Backend | Python 3.11, FastAPI, Uvicorn, SQLAlchemy, Alembic, Pydantic v2, pandas / NumPy, pypdf, BeautifulSoup |
| AI | OpenAI-compatible LLM gateway (OpenRouter, OpenAI, Gemini, LM Studio, vLLM), MCP server, TF-IDF retrieval |
| Data | SQLite (default) or PostgreSQL 16, Redis 7 cache and pub/sub |
| Testing | pytest (1,400+ backend tests), Vitest (~600 frontend tests), Playwright end-to-end |
| Delivery | Docker multi-stage image (published to GHCR on release), one-command installer |

</details>

---

## 🚀 Quick start

```bash
git clone https://github.com/Hitheshkaranth/OpenTerminalUI.git
cd OpenTerminalUI
./install.sh          # macOS / Linux / WSL   (Windows: ./install.ps1)
```

The installer detects your OS, creates `.env` with strong generated secrets, seeds an admin account with a unique password, uses **Docker if available, otherwise a local Python + Node setup**, and prints your login:

```
 OpenTerminalUI is ready  ->  http://localhost:8000
   email:    admin@openterminal.local
   password: <generated unique password>
```

**Prerequisites:** Docker, *or* Python 3.11+ and Node 20+. All API keys are optional; the app runs on free fallback sources.

**Security & deployment:** an unset `OPENTERMINALUI_ENV` now means production (required secrets, Postgres, migrations, WebSocket tokens). If you are upgrading an existing install, read [docs/UPGRADING-security-rehaul.md](docs/UPGRADING-security-rehaul.md) first.

<details>
<summary><b>Docker by hand</b></summary>

```bash
cp .env.example .env    # set OPENTERMINALUI_ENV, JWT_SECRET_KEY, CACHE_SIGNING_KEY, REDIS_PASSWORD, POSTGRES_PASSWORD
docker compose up --build                       # backend + frontend + Redis + PostgreSQL
```
</details>

<details>
<summary><b>Local development (hot reload)</b></summary>

```bash
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
PYTHONPATH=. uvicorn backend.main:app --reload --port 8000

cd frontend && npm ci && npm run dev          # http://127.0.0.1:5173
```
</details>

**Adding data keys:** run `make keys` for a guided wizard, or (as an admin) use **Settings → Data Providers** in the app to set, test and clear keys live.

| Key | Unlocks |
|---|---|
| `FMP_API_KEY` | US fundamentals, earnings, peers |
| `FINNHUB_API_KEY` | US real-time WebSocket ticks |
| `KITE_API_KEY` / `KITE_API_SECRET` / `KITE_ACCESS_TOKEN` | India NSE / BSE real-time and history, holdings import |
| `FRED_API_KEY` | Macro series |
| `OPENROUTER_API_KEY` | Hosted LLMs for the agent and AI features |
| `AIMLAPI_API_KEY` | Hosted LLMs via AI/ML API (with `AGENT_PROVIDER=aimlapi`) |

---

## 🤖 AI models

Every AI feature (agent, briefings, filings analysis, Q&A, concall summaries, KPI and value-chain extraction, news emotion) goes through one gateway. Pick a provider:

| Setup | Configuration |
|---|---|
| **Hosted (OpenRouter)** | `AGENT_PROVIDER=openrouter`, `OPENROUTER_API_KEY=…`, `AGENT_MODEL=<model id>` |
| **Hosted (AI/ML API)** | `AGENT_PROVIDER=aimlapi`, `AIMLAPI_API_KEY=…`, optional `AIMLAPI_MODEL=<model id>` (default `openai/gpt-4.1-mini`; ids from `https://api.aimlapi.com/v1/models`). If `AGENT_PROVIDER` is unset and this is the only hosted LLM key, it is picked automatically |
| **Local (LM Studio)** | `AGENT_PROVIDER=lmstudio`, `LM_STUDIO_BASE_URL=http://localhost:1234/v1`, `LM_STUDIO_MODEL=<model id>` |
| **Self-hosted gateway (vLLM etc.)** | As LM Studio, plus `LM_STUDIO_API_KEY=…` if the gateway requires a bearer token |

| Variable | Default | Purpose |
|---|---|---|
| `AGENT_MAX_TOKENS` | `4096` | Per-turn budget for the agent. Reasoning models need room to think *and* answer. |
| `AGENT_FALLBACK_MODELS` | – | Comma-separated models tried when the primary is rate-limited or unavailable |
| `LM_STUDIO_ENABLED` | `true` | Master switch for the local-model path |
| `OPENTERMINALUI_LM_STUDIO_TIMEOUT_SECONDS` | `240` | Per-request timeout for slow local models (also `lm_studio_timeout_seconds` in `backend/config/settings.yaml`) |
| `FILINGS_WATCH_ENABLED` | `true` | Background polling for new filings and alerts |

Reasoning models are supported: structured (JSON) calls disable thinking via `chat_template_kwargs` on local servers, so the token budget goes to the answer. If no model is reachable, features fall back to deterministic engines (lexical filings extraction, FinBERT / lexical sentiment) and say so in the UI.

---

## 📁 Project structure

```
backend/                FastAPI app
  api/routes/           REST route modules (equity, F&O, backtest, risk, OMS, providers…)
  agent/                AI agent: orchestrator, tool registry, debate, Strategy Lab
  mcp/                  MCP server (stdio / HTTP) over the agent tools
  filings_rag/          Filings Intelligence: sources, parsing, retrieval, analysis, knowledge
  filings_watch/        Background watcher that turns new filings into alerts
  business_metrics/     KPI, revenue-mix and market-share extraction
  value_chain/          Suppliers / customers / competitors / raw materials
  thematic_indices/     Theme baskets and benchmark-relative performance
  ideas/ results_tracker/ raw_materials/ peer_kpis/ valuation/   Research pack
  core/                 Unified fetcher, providers, backtesting, risk, technicals
  pure_jump_vol/        Pure-jump volatility model (fit, filter, signals)
  services/ shared/     LLM gateway, caching, DB session, market classifier
  tests/                pytest suite
frontend/               React + Vite SPA
  src/pages/            Screens
  src/components/       Terminal design system and feature components (incl. ai/AiVisuals)
  src/agent/            Agent console, SSE client, artifact rendering
  src/api/              Typed API clients
  tests/e2e/            Playwright specs
plugins/                Example plugins
scripts/                Installer helpers, screenshot capture, PJV research CLI (scripts/pjv)
packaging/windows/      PyInstaller build for a Windows desktop executable
docs/                   Architecture notes, guides and design docs
assets/                 Logo and README screenshots
```

---

## ✅ Testing

```bash
PYTHONPATH=. pytest backend/tests -q            # backend
cd frontend && npx vitest run && npm run build  # frontend unit tests + type-checked build
cd frontend && npm run test:e2e                 # Playwright end-to-end
make gate                                       # backend tests + frontend build
```

Re-capture the README screenshots from a running instance:

```bash
cd frontend && OT_BASE=http://127.0.0.1:8000 OT_TOKEN_FILE=/path/to/jwt.txt node ../scripts/capture_readme.mjs
```

## 🌐 Language / 语言

The interface is available in **English** and **简体中文**. The choice applies everywhere at once: navigation, every page and panel, chart labels, tables, dates and the footer. It is saved in the browser.

<table>
<tr>
<td width="50%"><img src="assets/readme/dashboard.jpg" alt="Market overview in English" /></td>
<td width="50%"><img src="assets/readme/dashboard-zh.jpg" alt="市场概览（中文界面）" /></td>
</tr>
<tr>
<td colspan="2"><img src="assets/readme/language-profile.jpg" alt="Language selector in the profile settings" /></td>
</tr>
</table>

You can switch in four places: the footer (`EN / 中文`), the top bar button, **Account → Profile → Language / 语言**, and **Settings → Language**. Market data, tickers, company and person names, news headlines and AI-generated answers are shown in their source language.

## ⌨️ Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl+G` | GO bar: symbols, commands and natural-language questions |
| `Ctrl+K` | Command palette |
| `Ctrl+J` | Toggle the AI agent console |
| `F1`–`F9` | Switch workspaces |
| `1`–`7` | Chart timeframes |
| `Esc` | Close the active panel |

## 🤝 Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Branch as `feat/…` or `fix/…`, add tests with the change, run `make gate`, and open a PR with a clear description.

## 📄 License

[MIT](LICENSE). Free to use, modify and distribute, including commercially.

<div align="center"><sub>Market data is provided by third-party sources and may be delayed. Nothing in this software is investment advice.</sub></div>
