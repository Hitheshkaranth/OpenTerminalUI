# Roadmap

This page lists what has shipped, release by release, and the gaps that are visible in the current code. It has no dates for future work. Release notes and downloads are on the [Releases page](https://github.com/Hitheshkaranth/OpenTerminalUI/releases).

---

## Shipped releases

### 1.0.0 (2026-12-25): first stable release

Read the [upgrade notes](https://github.com/Hitheshkaranth/OpenTerminalUI/releases/tag/v1.0.0) before deploying: an unset `OPENTERMINALUI_ENV` now means production.

**AI agent**
- AI/ML API (`aimlapi`) as an agent provider; picked automatically when its key is the only hosted LLM key. See [AI Agent](AI-Agent).
- Opt-in per-user risk policy applied to the agent's position-sizing analysis; simulated portfolios only.
- Reliable live evaluation of agent runs; historical (evidence-cutoff) research mode; strategy experiments with walk-forward and holdout checks.

**Interface**
- English / Simplified Chinese switch across every screen, without a reload. See [Language](Language).
- Guided workflows and shared quick access; terminal onboarding (`SETUP`), watchlist imports (TXT/CSV/TradingView) and session-aware Data Quality.
- Linked watchlist review desk.
- Portfolio shows each holding in its own currency; mixed USD/INR books are no longer summed without FX.

**Markets and data**
- Nano (XNO-USD) in the crypto universe; crypto opens in the chart workstation.
- Market data provenance enforced end to end; provider-key aliases (`OPENTERMINALUI_*`) counted correctly.
- Backtests: an opt-in "use simulated prices if real data is unavailable" switch. Off by default; simulated runs are marked SIMULATED.

**Plugins**
- The plugin runtime now runs plugins: live ticks and closed bars reach enabled plugins with a 2-second timeout and per-plugin failure isolation; `create_alert` stores real alerts; invalid manifests are reported; reload keeps the enabled state.
- New example: `unusual_mentions_detector` (AssetFeed attention flag, opt-in with `ASSETFEED_API_KEY`). See [Plugins](Plugins).

**Security, scale and quality**
- Auth, tenancy and infrastructure hardening: single-use password reset tokens, fail-closed production defaults, per-user scoping of holdings, scripts, lab records, agent and MCP reads, tokens on WebSockets, SSRF-safe webhooks, Redis-backed rate limits and login lockout.
- Backtests and user strategies off the event loop (strategies in a resource-limited subprocess); atomic paper-order fills.
- 88 issues fixed from a QA pass of every screen in English and Chinese.

### 0.9.0 (2026-11-01): connected research
- **Today** inbox for thesis changes and scheduled-screen entries/exits, with source evidence and per-account review state.
- **Research dossiers**: measurable thesis conditions, dated observations, optional daily SEC/NSE filing ingestion, revision history, revocable sharing, evidence exports.
- Scheduled screens (daily/weekly) with explicit data coverage; missing data is never treated as an exit.
- Earnings reviews that keep the original expectations next to sourced actuals.
- Portfolio relationship research (shared suppliers, customers, commodities) with citations.
- Frozen experiments: CSV readiness checks, exploratory and point-in-time modes, deterministic replay.
- Recoverable agent runs and evidence exports.

### 0.8.0 (2026-09-29): trust the numbers
- Provenance on every snapshot (`live / delayed / cached / synthetic / unavailable`, source, as-of); per-provider health in the status bar.
- Fabricated values removed or labelled across ticker tape, yield curve, insiders, dividends and order book.
- **Settings → Data Providers**: status, and admin key management from the browser.
- Zerodha Kite holdings/positions import and CSV import (Zerodha / Groww / generic).
- Paper Buy/Sell from the symbol rail; alert actions (paper order, watchlist, webhook) with dry-run.
- Grouped navigation rail, Context Rail, unified events hub, linked research notes.
- Agent: persisted runs and threads, memory and reflections, approval-gated actions, persona ensemble; MCP surface expanded to 45 tools with API-key auth and HTTP transport.
- Security fixes (screener and strategy sandbox escapes, path traversal, IDOR, admin-only plugin controls) and about 200 verified bug fixes.

### 0.7.0 (2026-09-12): economics and quant research
- FXMacroData as the free, no-key economics tier; Data Explorer tab.
- Alpha Zoo, Strategy Export, robustness testing, Shadow Account, Research Autopilot.
- Screener alerts, PWA support, audit log, plugin gallery, earnings calendar.

### 0.6.0 (2026-07-05)
- Screener agent (why a stock is in or out of a screen); streaming debate.
- Native Gemini provider.
- Portfolio, Portfolio Lab, Mutual Funds and News redesigned; multi-asset terminal and advanced charting.
- Published Docker image `ghcr.io/hitheshkaranth/openterminalui`.

### 0.5.0 (2026-06-21): the research agent
- Agent console (`Ctrl/Cmd+J`) with a tool-using loop, screen-aware context, multi-agent debate and Strategy Lab.
- MCP server over the agent tools.
- Research knowledge base (arXiv, URL and PDF ingest, TF-IDF retrieval).
- Parameter sweeps, robustness suite, 30+ performance metrics.
- One-command installer.

### 0.4.0 (2026-06-14)
- Pair Trading Lab; 16+ strategy templates; Riskfolio-style Portfolio Optimizer (frontier, HRP, Black-Litterman, risk parity, NCO).

### 0.3.0 (2026-05-17)
- Local LLM via LM Studio (Gemma) for news sentiment/emotion, screener, briefings, backtest and risk explanations.
- Architecture fixes; linux/arm64 Docker image as a release asset.

### 0.2.0 (tag only, no release notes)
- Analytics dashboards, Alert Engine v2 and workspace tooling.

### 0.1.1 (2026-03-28): first public release
- Multi-market terminal (NSE/BSE, US, F&O, crypto) with the chart workstation, screener and breakout scanners, F&O analytics, backtesting and Model Lab, Portfolio Lab, risk/OMS/governance, paper trading, alerts, plugins, PDF/Excel/CSV export and PWA support. macOS arm64 build.

---

## Next

Gaps that are visible in the code or docs today. They are not commitments and have no dates.

**Plugins**
- An on-screen panel for plugin output. Today flags reach only the backend log and, with `create_alerts`, the Alerts page.
- A sandbox, resource limits and a real network permission. Plugins currently run as trusted in-process Python.
- Persist enabled plugins across restarts and coordinate them across replicas.
- Deliver `on_portfolio_update`; give `execute_scripts` a capability (it is accepted by the validator but unused).
- Show rejected manifests on the Plugins page (the API already returns them); a plugin registry (the page shows a placeholder).

**Ops dashboard**
- Several controls are disabled because nothing backs them: flattening positions (no broker position feed), cancelling OMS orders (no order-cancel endpoint), model deployment, and the live execution tape (no execution feed).

**Research and backtesting**
- Experiments and Strategy Lab replay only single-instrument SMA strategies; no historical-universe selection.
- Screen-result alerts support tick conditions only; fundamental expressions and scheduled universe scans are rejected until an evaluator exists.
- Research retrieval is lexical, not embedding-based.

**Interface**
- The language preference is stored per browser, not per account; backend and provider messages are English only.

---

## Known limitations

| Limitation | Effect |
|---|---|
| Zerodha Kite needs a new access token every day | Live Indian data from Kite stops until the token is refreshed |
| NSE may block automated requests (especially from cloud or Docker IPs) | Indian data falls back to other providers or labelled synthetic data |
| Free-tier data APIs (FMP, Finnhub and others) are rate-limited | Heavy use returns cached, delayed or unavailable data, labelled in the UI |
| Free OpenRouter models are often rate-limited or retired | Agent runs fail over to `AGENT_FALLBACK_MODELS`; set another model or use a local one |
| Paper trading is simulated | No live broker orders are placed by any feature |

See [Data Providers](Data-Providers) for provider setup.
