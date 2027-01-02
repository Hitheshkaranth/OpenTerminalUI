<div align="center">

<img src="assets/logo.png" alt="OpenTerminalUI" width="420" />

### An open-source research terminal for Indian and US markets

Equities, F&O, crypto, forex, commodities and macro in one self-hosted terminal, with filings intelligence and an AI analyst that cites its sources.

<p>
  <a href="https://github.com/Hitheshkaranth/OpenTerminalUI/releases/latest"><img src="https://img.shields.io/badge/version-1.0.0-0f172a" alt="Version 1.0.0" /></a>
  <img src="https://img.shields.io/badge/python-3.11-3776AB?logo=python&logoColor=white" alt="Python 3.11" />
  <img src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React_18-TypeScript-61DAFB?logo=react&logoColor=black" alt="React 18 + TypeScript" />
  <img src="https://img.shields.io/badge/Docker-ghcr.io-2496ED?logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License" />
</p>

<p>
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#feature-tour"><b>Features</b></a> ·
  <a href="#ai-models"><b>AI models</b></a> ·
  <a href="#language--语言"><b>中文</b></a> ·
  <a href="https://github.com/Hitheshkaranth/OpenTerminalUI/wiki"><b>Wiki</b></a> ·
  <a href="https://hitheshkaranth.github.io/OpenTerminalUI/"><b>Website</b></a>
</p>

<img src="assets/readme/dashboard.jpg" alt="OpenTerminalUI market overview: indices, research workflows, ideas radar, movers, theme leaders" width="100%" />

</div>

---

## What it is

OpenTerminalUI is a keyboard-first research terminal you run on your own machine. It covers NSE / BSE and NYSE / NASDAQ equities, Indian F&O, crypto (including Nano, `XNO-USD`), forex, commodities, bonds, ETFs, mutual funds and macro data.

Most retail tools stop at price charts and ratios. This one is built for the research behind a position: reading what a company filed, tracking what management promised, mapping its suppliers and customers, and testing an idea in simulation before any money is involved.

- **Evidence first.** Filings Intelligence reads 10-Ks, 10-Qs, earnings releases, annual reports and concall transcripts. Every finding carries a verbatim quote with document and page.
- **An AI analyst, not a trader.** The agent researches whether a stock is worth buying and shows the tool results and sources behind its answer. It does not trade for you.
- **Honest data.** Quotes carry provenance (`live`, `delayed`, `cached`, `synthetic`), and fallback data is labelled in the UI.
- **Yours.** MIT-licensed and self-hosted. Runs on free data sources by default, and can use a local LLM.

More detail: [Features](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Features) · [Architecture](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Architecture) · [Roadmap](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Roadmap)

---

## Feature tour

Screenshots are taken from the running app with `scripts/capture_readme.mjs`. Company examples use published historical data and are not investment recommendations.

### Security Hub

One page per company: snapshot, interactive price chart, key ratios, filings signals, reverse DCF and catalysts, plus tabs for financials, underwriting, news, ownership, estimates, peers, ESG, insiders and filings.

<img src="assets/readme/security-hub.jpg" alt="Security Hub overview for NVDA" width="100%" />

### Filings Intelligence

Import SEC filings (10-K, 10-Q, 8-K earnings releases), NSE documents (annual reports, concall transcripts, investor presentations, announcements) or upload a PDF. The pipeline scores 21 drivers, from growth engines (order book, client wins, capacity, approvals, guidance raises) to headwinds (client concentration, margin pressure, regulatory action, guidance cuts). A finding is kept only if its quote is found in the source. You can also ask free-form questions and get cited answers, read concall summaries and track guidance over time.

<table>
  <tr>
    <td width="50%"><img src="assets/readme/filings-intelligence.jpg" alt="Growth engines and headwinds with verified quotes for NVDA" /></td>
    <td width="50%"><img src="assets/readme/ai-briefing.jpg" alt="AI investment briefing for AAPL with bull case, bear case and key risks" /></td>
  </tr>
  <tr>
    <td><b>Growth engines vs headwinds</b>, each claim linked to its filing quote and page.</td>
    <td><b>AI briefing</b>: bull case, bear case and key risks from fundamentals and headlines.</td>
  </tr>
  <tr>
    <td><img src="assets/readme/business-metrics.jpg" alt="Operating KPIs extracted from MSFT filings" /></td>
    <td><img src="assets/readme/value-chain.jpg" alt="NVDA value chain: suppliers cited to the 10-K" /></td>
  </tr>
  <tr>
    <td><b>Operating KPIs</b> extracted from filings with citations.</td>
    <td><b>Value chain</b>: suppliers, customers and competitors from filings, resolved to listed tickers.</td>
  </tr>
</table>

### Fundamental underwriting

The **Underwrite** tab in Security Hub (`UW` in the command bar) works through four questions: is it a good business, are the profits real, is the balance sheet sound, and what is it worth against today's price?

- **Business and cash quality**: return on invested capital, cash conversion, accruals, an owner-earnings range, leverage and interest cover, and where the operating cash went. Piotroski, Altman and Beneish checks are shown where they apply.
- **Bear, base and bull values** from a DCF in which growth and returns fade over time. Banks and other financials use a residual-income model instead. Growth, margins, returns, fade and weights are editable.
- **What the price implies**: the growth today's price requires, next to your base case.
- **Save to a dossier**: freeze the case with its inputs and price, and set conditions that notify you when a metric breaches your limit.

Each metric shows its formula and reporting period. Missing inputs show as missing instead of zero, and Piotroski reports how many of its nine checks could be evaluated. Operating income is the figure as filed when Yahoo supplies it for every period. The AI agent can read the same analysis.

Limits: free data usually covers about four annual periods, too short to prove a lasting advantage. Comparisons with the share price are switched off when a company reports in a different currency (for example INFY, USD against INR). The starting assumptions are defaults to edit, not forecasts.

### Research dossiers

Keep a thesis, assumptions, catalysts and invalidation conditions next to the evidence. Evidence is marked supporting, opposing or neutral and keeps its source link and date. Dossiers keep revision history, can watch for new filings, and can be shared as revocable read-only snapshots. The **Today** view collects thesis changes and screen entries and exits for review.

<table>
  <tr>
    <td width="50%"><img src="assets/readme/research-dossiers.png" alt="Apple research dossier with thesis and saved research navigation" /></td>
    <td width="50%"><img src="assets/readme/research-evidence.png" alt="Apple evidence with source links and publication dates" /></td>
  </tr>
</table>

### AI research agent

A slide-over console (`Ctrl+J`) that picks tools, fetches data and writes its answer from the results, with snapshots and tables rendered as cards. Modes include a multi-agent debate (analyst team, then bull vs bear, then a summary view), Strategy Lab (tune an SMA strategy, then test it on a held-out period), and historical research with an evidence cutoff date. The same tools are available as an authenticated MCP server for MCP clients. See [AI Agent](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/AI-Agent).

<img src="assets/readme/agent.jpg" alt="AI agent comparing MSFT and GOOGL using live tool calls" width="100%" />

### Markets, charts and discovery

<table>
  <tr>
    <td width="50%"><img src="assets/readme/chart.jpg" alt="TSLA candlestick chart with indicators" /></td>
    <td width="50%"><img src="assets/readme/screener.jpg" alt="Screener with presets and multi-market scan" /></td>
  </tr>
  <tr>
    <td><b>Charts</b>: indicators, drawing tools, replay, compare and multi-pane workstations.</td>
    <td><b>Screener</b>: guru and thematic presets, a formula engine and filings-based fields.</td>
  </tr>
  <tr>
    <td><img src="assets/readme/heatmap.jpg" alt="Market heatmap by sector and market cap" /></td>
    <td><img src="assets/readme/themes.jpg" alt="Thematic indices vs benchmark" /></td>
  </tr>
  <tr>
    <td><b>Heatmap</b> by sector and market cap, with drill-down.</td>
    <td><b>18 thematic indices</b> (defence, railways, EMS, AI semis and more) against a benchmark.</td>
  </tr>
</table>

### Derivatives, backtesting and cross-asset

<table>
  <tr>
    <td width="50%"><img src="assets/readme/options-strategy.jpg" alt="Options strategy builder with payoff" /></td>
    <td width="50%"><img src="assets/readme/backtesting.jpg" alt="Backtesting control deck with performance summary" /></td>
  </tr>
  <tr>
    <td><b>F&amp;O</b>: option chain with Greeks, multi-leg strategy builder, OI and PCR, futures term structure.</td>
    <td><b>Backtesting</b>: strategy templates, execution costs, walk-forward, Monte Carlo, Model Lab and Portfolio Lab. Missing price data fails the run unless you opt in to simulated prices, which are marked <code>SIMULATED</code>.</td>
  </tr>
  <tr>
    <td><img src="assets/readme/commodities.jpg" alt="Commodities terminal with crude oil snapshot" /></td>
    <td><img src="assets/readme/crypto.jpg" alt="Crypto command center" /></td>
  </tr>
  <tr>
    <td><b>Commodities</b>: energy, metals and agriculture, with the listed companies each move affects.</td>
    <td><b>Crypto</b>: market board, movers, sectors, DeFi, derivatives and correlation.</td>
  </tr>
</table>

### Paper trading and workspaces

Paper trading is simulated: no orders go to a broker. Saved paper risk limits (concentration, stop risk, quote age, price drift) are checked on paper orders. A hypothetical stop is used for sizing and risk checks only.

<img src="assets/readme/paper-risk-order-entry.png" alt="Paper order entry with the USD ledger, order trigger and a separate hypothetical risk-stop field" width="100%" />

<table>
  <tr>
    <td width="50%"><img src="assets/readme/mission-control.jpg" alt="Mission control workspace" /></td>
    <td width="50%"><img src="assets/readme/launchpad.jpg" alt="Launchpad multi-panel workspace" /></td>
  </tr>
  <tr>
    <td><b>Mission control</b>: workspace presets for different desks.</td>
    <td><b>Launchpad</b>: drag-and-drop panels with pop-outs and saved layouts.</td>
  </tr>
</table>

<details>
<summary><b>Everything else</b></summary>

| Area | Included |
|---|---|
| Portfolio | Multiple portfolios, Zerodha Kite and CSV import (Zerodha, Groww, generic), allocation and attribution, risk metrics, trade journal, position sizer |
| Risk | VaR / CVaR, EWMA volatility, factor exposures, stress scenarios, correlation regimes |
| Quant | Factor dashboard, Alpha Zoo, statistics lab, pair-trading lab, strategy export (Pine / MQL5), model governance |
| Monitoring | Ideas board, filings watch alerts, results tracker, earnings calendar, events |
| Alerts | Multi-condition rules, delivered in-app or by email, Slack, Telegram or webhook |
| Macro and fixed income | Economic calendar, yield curve, bond analytics, forex, ETF and mutual fund analytics |
| Workflow | Guided workflows (`FLOW`), first-run setup (`SETUP`), watchlist import from TXT/CSV/TradingView, Data Quality console |
| Extensibility | Plugins, Python scripting, custom indicators, saved views, MCP server |

The Portfolio Risk Metrics panel uses today's holdings to calculate historical daily returns. It weights each holding by its value at the previous close. For portfolios with multiple currencies, the panel uses local prices without currency conversion.

For a named portfolio, Annualized Return includes unspent starting cash, counts purchases beyond that cash as money added, and shows the plain return until the portfolio is a year old. Holdings without a live price are left out of its value and P&L.

</details>

---

## Downloads

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/stats/downloads-dark.svg" />
  <img src="assets/stats/downloads-light.svg" alt="Total downloads of the ghcr.io/hitheshkaranth/openterminalui Docker image over time, with downloads per day" width="100%" />
</picture>

Downloads of the [Docker image](https://github.com/Hitheshkaranth/OpenTerminalUI/pkgs/container/openterminalui), updated daily by a GitHub Action from the package page (`scripts/download_stats.py`). Raw numbers: [`assets/stats/downloads.csv`](assets/stats/downloads.csv).

---

## Quick start

```bash
git clone https://github.com/Hitheshkaranth/OpenTerminalUI.git
cd OpenTerminalUI
./install.sh            # macOS / Linux / WSL
# Windows (PowerShell):  .\install.ps1
```

The installer creates `.env` with generated secrets, seeds an admin account with a unique password, uses Docker if a Docker daemon is running (otherwise a local Python + Node setup), and prints your login:

```
 OpenTerminalUI is ready  ->  http://localhost:8000
   email:    admin@openterminal.local
   password: <generated unique password>
```

Force a mode with `OTUI_MODE=docker ./install.sh` or `OTUI_MODE=local ./install.sh`. Prerequisites: Docker, or Python 3.11 and Node 22.12+. Data-provider keys are optional.

<details>
<summary><b>Docker Compose by hand</b></summary>

```bash
cp .env.example .env    # fill in JWT_SECRET_KEY, CACHE_SIGNING_KEY, REDIS_PASSWORD, POSTGRES_PASSWORD
docker compose up -d --build    # app on :8000, plus Redis and PostgreSQL
```

A blank `OPENTERMINALUI_ENV` means production: secrets are required and SQLite is refused. Upgrading an older install? Read [docs/UPGRADING-security-rehaul.md](docs/UPGRADING-security-rehaul.md).
</details>

<details>
<summary><b>Published Docker image</b></summary>

Each release publishes a multi-arch image (linux/amd64, linux/arm64) to `ghcr.io/hitheshkaranth/openterminalui`, tagged with the version and `latest`.

```bash
docker pull ghcr.io/hitheshkaranth/openterminalui:latest
docker run --env-file .env -p 8000:8000 ghcr.io/hitheshkaranth/openterminalui:latest
```

The `.env` must contain the required secrets and a `DATABASE_URL`, or set `OPENTERMINALUI_ENV=development` with `DATABASE_URL=sqlite:////data/openterminal.db` for single-user use.
</details>

<details>
<summary><b>Manual development setup (hot reload)</b></summary>

```bash
cp .env.example .env    # set OPENTERMINALUI_ENV=development; set JWT_SECRET_KEY + CACHE_SIGNING_KEY or logins reset on each restart
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt -r backend/requirements-dev.txt
PYTHONPATH=. python scripts/seed_admin.py               # admin from BOOTSTRAP_ADMIN_* in .env
PYTHONPATH=. uvicorn backend.main:app --reload --port 8010

cd frontend && npm ci && npm run dev                      # http://localhost:5173
```

The Vite dev server proxies `/api` to `http://127.0.0.1:8010`. Use `VITE_PROXY_TARGET` to point it elsewhere.
</details>

Full instructions: [Getting Started](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Getting-Started).

### Data keys

Run `make keys` for a guided wizard, or as an admin use **Settings → Data Providers** to set, test and clear keys. See [Data Providers](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Data-Providers).

| Key | Unlocks |
|---|---|
| `FMP_API_KEY` | US fundamentals, earnings, peers |
| `FINNHUB_API_KEY` | US real-time ticks over WebSocket |
| `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_ACCESS_TOKEN` | NSE / BSE real-time data and history, holdings import |
| `FRED_API_KEY` | Macro series |

**Data limits, stated plainly:**

- Zerodha Kite access tokens expire daily. Without a fresh `KITE_ACCESS_TOKEN`, Indian data falls back to other sources.
- NSE may block automated requests, especially from cloud or container IPs. Fallback data is labelled.
- Data marked `delayed`, `cached` or `synthetic` is labelled as such in the UI. Free sources may be delayed.

---

## AI models

Every AI feature (agent, briefings, filings analysis and Q&A, concall summaries, KPI and value-chain extraction, news emotion) uses one OpenAI-compatible gateway. Set `AGENT_PROVIDER` to one of `openrouter`, `openai`, `gemini`, `aimlapi`, `martllm`, `atlascloud`, `trustedrouter`, `aiapi_network`, `voight`, `quicksilverpro` or `lmstudio`.

| Setup | Configuration |
|---|---|
| OpenRouter | `AGENT_PROVIDER=openrouter`, `OPENROUTER_API_KEY`, `AGENT_MODEL=<model id>` |
| OpenAI | `AGENT_PROVIDER=openai`, `OPENAI_API_KEY`, `AGENT_MODEL=<model id>` |
| Gemini | `AGENT_PROVIDER=gemini`, `GEMINI_API_KEY`, `AGENT_MODEL=<gemini model>` |
| AI/ML API | `AGENT_PROVIDER=aimlapi`, `AIMLAPI_API_KEY`, optional `AIMLAPI_MODEL` (default `openai/gpt-4.1-mini`). Picked automatically if `AGENT_PROVIDER` is unset and it is the only hosted LLM key |
| MartLLM | `AGENT_PROVIDER=martllm`, `MARTLLM_API_KEY` ([get a key](https://martllm.com/signup?ref=agent:openterminalui&next=/dashboard/keys)), optional `MARTLLM_MODEL` (default `deepseek/deepseek-v4.1-flash`; ids from `https://api.martllm.com/v1/models`) |
| Atlas Cloud | `AGENT_PROVIDER=atlascloud`, `ATLASCLOUD_API_KEY` ([get a key](https://console.atlascloud.ai/api-keys?utm_source=github&utm_medium=link&utm_campaign=OpenTerminalUI)), optional `ATLASCLOUD_MODEL` (default `deepseek-ai/deepseek-v4-flash`; ids from `https://api.atlascloud.ai/v1/models`, which needs the key; [docs](https://www.atlascloud.ai/docs?utm_source=github&utm_medium=link&utm_campaign=OpenTerminalUI)) |
| TrustedRouter | `AGENT_PROVIDER=trustedrouter`, `TRUSTEDROUTER_API_KEY` ([get a key](https://trustedrouter.com/console/api-keys)), optional `TRUSTEDROUTER_MODEL` (default `deepseek/deepseek-v4-flash`; ids from `https://api.trustedrouter.com/v1/models`) |
| AI API (aiapi.network) | `AGENT_PROVIDER=aiapi_network`, `AIAPI_NETWORK_API_KEY` ([get a key](https://aiapi.network/keys)), optional `AIAPI_NETWORK_MODEL` (default `deepseek-v4.1-flash`; [model ids](https://aiapi.network/models)) |
| Voight | `AGENT_PROVIDER=voight`, `VOIGHT_API_KEY` ([get a key](https://dashboard.voight.xyz/keys)), optional `VOIGHT_MODEL` (default `qwen/qwen4-35b-a3b`; [model ids](https://voight.xyz/models)) |
| QuickSilver Pro | `AGENT_PROVIDER=quicksilverpro`, `QUICKSILVERPRO_API_KEY` ([get a key](https://quicksilverpro.io/dashboard/)), optional `QUICKSILVERPRO_MODEL` (default `deepseek-v4.1-flash-1214`; [model ids](https://quicksilverpro.io/models/)) |
| Local (LM Studio, vLLM or similar) | `AGENT_PROVIDER=lmstudio`, `LM_STUDIO_BASE_URL=http://localhost:1234/v1`, `LM_STUDIO_MODEL=<model id>`, plus `LM_STUDIO_API_KEY` if the server needs a token |

Useful settings: `AGENT_FALLBACK_MODELS` (comma-separated models tried when the primary is rate-limited or unavailable), `AGENT_MAX_TOKENS` (default `4096`), `OPENTERMINALUI_LM_STUDIO_TIMEOUT_SECONDS` for slow local models.

If no model is reachable, features fall back to deterministic engines (lexical filings extraction, lexical sentiment) and the UI says so.

The agent is for analysis: it researches and explains whether a stock looks worth buying, with sources. It is not investment advice and does not place real orders. See [AI Agent](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/AI-Agent).

---

## Language / 语言

The interface switches between **English** and **简体中文** without a reload: navigation, pages, panels, chart labels, tables and dates. The choice is saved in the browser.

<table>
<tr>
<td width="50%"><img src="assets/readme/dashboard.jpg" alt="Market overview in English" /></td>
<td width="50%"><img src="assets/readme/dashboard-zh.jpg" alt="市场概览（中文界面）" /></td>
</tr>
<tr>
<td colspan="2"><img src="assets/readme/language-profile.jpg" alt="Language selector in the profile settings" /></td>
</tr>
</table>

Switch from the footer (`EN / 中文`), the `中文/EN` button in the top bar, **Account → Profile → Language / 语言**, or **Settings → Language**. Market data, tickers, company names, news and AI answers stay in their source language. See [Language](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Language).

---

## Plugins

Plugins are Python packages with a `plugin.yaml` manifest. Enabled plugins receive `on_init`, `on_tick`, `on_bar_close` (closed 1m, 5m and 15m bars from live ticks) and `on_shutdown`. Tick and bar calls time out after 2 seconds, and one failing plugin never affects the others. `on_portfolio_update` exists on the base class but is not called yet. Permissions are `read_quotes`, `read_portfolio` and `create_alerts`. An admin enables plugins on the **Plugins** page.

Plugins run as trusted code in the backend process, with no sandbox or network isolation. Only enable plugins you have read.

Examples in `plugins/examples/`: `unusual_volume_detector`, `rsi_divergence_scanner`, `sector_rotation_monitor`, and `unusual_mentions_detector`, which flags US stocks and coins whose AssetFeed mention count jumps against their own last 30 days. It needs `ASSETFEED_API_KEY`, stays idle without it, skips NSE/BSE symbols, and reports an attention flag, not a buy or sell signal. See [Plugins](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Plugins).

---

## Project structure

```
backend/                FastAPI app
  api/routes/           REST and WebSocket routes
  agent/                AI agent: orchestrator, tools, debate, Strategy Lab
  mcp/                  MCP server over the agent tools
  underwriting/         Business quality metrics and bear/base/bull valuation
  filings_rag/          Filings Intelligence: sources, parsing, retrieval, analysis
  filings_watch/        Background watcher that turns new filings into alerts
  business_metrics/ value_chain/ thematic_indices/ ideas/ results_tracker/   Research pack
  core/                 Unified fetcher, providers, backtesting, risk, technicals
  plugins/              Plugin loader, dispatcher and context
  services/ shared/     LLM gateway, caching, DB session
  tests/                pytest suite
frontend/               React 18 + TypeScript + Vite
  src/pages/            Screens
  src/components/       Terminal design system and feature components
  src/agent/            Agent console
  src/i18n/             English / Chinese translations
  tests/e2e/            Playwright specs
plugins/examples/       Example plugins
scripts/                Installer helpers, admin seeding, screenshot capture
packaging/windows/      Windows desktop build
docs/                   Guides and design notes
```

Architecture overview: [Architecture](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Architecture).

---

## Testing

```bash
PYTHONPATH=. pytest backend/tests -q              # backend
cd frontend && npx vitest run && npm run build    # frontend unit tests + type-checked build
cd frontend && npm run test:e2e                   # Playwright end-to-end
make gate                                         # backend tests + frontend build
```

---

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl+G` | Focus the GO bar: symbols, commands and questions |
| `Ctrl+K` / `Cmd+K` | Command palette |
| `Ctrl+J` / `Cmd+J` | Toggle the AI agent console |
| `Ctrl+/` | Show all keyboard shortcuts |
| `g` then `h` / `s` / `p` / `w` / `n` / `c` / `b` | Go to Heatmap, Screener, Portfolio, Watchlist, News, Chart Workstation, Backtesting |
| `F1`–`F9` | Switch F&O modules (inside F&O) |
| `1`–`7` | Chart timeframes in the Chart Workstation (1m to 1M) |
| `Esc` | Close the palette or active menu |

---

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributing wiki page](https://github.com/Hitheshkaranth/OpenTerminalUI/wiki/Contributing). Branch as `feat/...` or `fix/...`, add tests with the change, run `make gate`, and open a PR with a clear description.

## License

[MIT](LICENSE). Free to use, modify and distribute, including commercially.

<div align="center"><sub>Market data comes from third-party sources and may be delayed. Nothing in this software is investment advice.</sub></div>
