# Features

This page lists every screen in OpenTerminalUI and what it does today. Screens are grouped the same way as the left navigation rail (Markets, Research, Charts, Derivatives, Portfolio, Quant, Risk & Ops, System). A few screens are reachable only from other screens or by URL; they are listed under the group they belong to and marked *(not in the rail)*.

All screens except sign-in, registration and shared research links require you to be signed in.

Data in every screen depends on which providers you have configured (see [Data Providers](Data-Providers)). Where a screen falls back to sample, synthetic, delayed or cached data, it says so on screen. Those labels are listed below where they apply.

Related pages: [AI Agent](AI-Agent) · [Plugins](Plugins) · [Language](Language)

---

## Global shell

These parts appear around every screen.

| Element | What it does |
|---|---|
| **GO bar** (`Ctrl+G` / `Cmd+G`) | Command line at the top of the shell. Type a ticker (`AAPL`, `RELIANCE`), a function code (`EQS`, `PORT`, `WL`, `BT`, `OPS`, `CRYP`, `FX`, `CMDTY`, `YCURVE`, `ECAL`, `HOT`, `DEPTH` and more), or ticker + function (`AAPL DES`, `AAPL GP`, `AAPL FA`, `AAPL OWN`, `AAPL EST`, `AAPL PEER`). Unknown tickers are rejected with a notice. A question such as "why is NVDA down today?" is sent to the AI and the answer opens in a panel. `Ctrl+R` inside the GO bar searches command history. |
| **Command palette** (`Ctrl+K` / `Cmd+K`) | Searchable list of screens and actions. `Ctrl+/` opens the keyboard shortcut help. `g` then a letter jumps to a screen: `g h` heatmap, `g s` screener, `g p` portfolio, `g w` watchlist, `g n` news, `g c` chart workstation, `g b` backtesting. |
| **AI agent console** (`Ctrl+J` / `Cmd+J`) | Research assistant that analyses whether a stock is worth buying and cites its sources. It does not place or confirm orders. Only shown after sign-in. See [AI Agent](AI-Agent). |
| **Workspace presets** | Trader, Quant, PM, Risk and Ops. The preset you pick changes the landing card, which Home sections and Cockpit panels come first, the quick links, and the default Launchpad layout. It is saved in the browser. |
| **Top bar** | Symbol search for the selected market (`/` focuses it; crypto included), country/market selector, display currency (INR/USD), theme toggle, the **中文 / EN** language button, and the notifications bell. |
| **Language** | The whole interface switches between English and Simplified Chinese: top bar button, footer selector, Account profile, Settings, and the sign-in page. See [Language](Language). |
| **Ticker tape** | Scrolling strip of NIFTY 50, SENSEX, USD/INR, S&P 500, NASDAQ, DOW, FTSE 100, DAX, Nikkei 225, gold, silver and crude. Values the live feed can't provide are shown as `delayed` (last known value) or `n/a`. Click an item to load it in the active chart. Turn it on or off in Settings. |
| **Alerts and notifications** | Triggered alerts appear as toasts. The bell opens a notification panel filtered by Alerts / News / System / Trades, with mark-all-read and dismiss. |
| **Quick access bar** | Pinned and recently visited tools. You can pin up to a fixed maximum. |
| **PWA install** | The app can be installed as a progressive web app. The browser offers an install prompt. |

---

## Markets

| Screen | Route | What it does |
|---|---|---|
| Home (Mission Control) | `/home` | Landing dashboard: live clocks, index/commodity heat strip, system health bar, portfolio mini-chart, profile completion, ideas radar, intelligence timeline, and a quick-nav grid of every desk. Auto or manual refresh. Layout follows the workspace preset. |
| Workflows | `/equity/workflows` | Guided workflow library. Search or filter by purpose, pin workflows, set a symbol context that carries into chart and company tools, and step through a workflow. |
| Getting started | `/equity/getting-started` | First-session checklist: checks provider health for your market, creates a watchlist, and links to Security Hub and research dossiers. Progress is saved in the browser. |
| Market (Stock detail) | `/equity/stocks` | Single-stock view with a chart and tabs: Overview, Market depth (`B` toggles it), Financials (annual/quarterly income, balance sheet, cash flow), Analysis, Peers, Valuation, Shareholding, Events and Earnings. Includes an AI bull/bear briefing built from fundamentals and news. |
| Market overview *(not in the rail)* | `/equity/dashboard` | Index strip, NSE large-cap movers, theme leaders, results from the last 14 days, earnings this week, bulk deals, and links into each research workflow. |
| Today | `/equity/monitoring` | Research inbox (changes to dossiers and screens), portfolio research impact, and watchlist and alerts panels. |
| Watchlist | `/equity/watchlist` | Multiple named watchlists (names must be unique). Table, heatmap and review-desk views. Live quotes, review status per symbol, sorting, filtering, import, CSV export, and pull-to-refresh on touch devices. |
| Hotlists | `/equity/hotlists` | Ranked lists: gainers, losers, most active, 52-week highs and lows, gap up/down, unusual volume. Each row has a sparkline. There is also an Ideas tab. |
| Heatmap | `/equity/heatmap` | Treemap of the equity universe sized by market cap, volume or turnover, grouped by sector or industry, with drill-down and top movers. Constituents with no live quote are dimmed and the screen says how many are affected. |
| News | `/equity/news` | Sentiment-scored headlines for the selected region or ticker, with search, period, sort, an overall sentiment summary, and load-more. If the sentiment service is down, the headline feed still loads with a fallback summary. |
| Economics | `/equity/economics` | Economic calendar (month view, next-24h list, event detail with actual/forecast/previous), macro dashboard by region, and a data explorer that runs FXMacroData operations. Needs `FXMACRODATA_API_KEY` for full data. |
| Commodities | `/equity/commodities` | Energy, metals and agriculture front-month futures with 1-month sparklines, a term-structure curve (contango/backwardation, observed quotes only), seasonality, and linked companies. If live quotes are unavailable, the screen says it is showing seeded sample values. |
| Forex | `/equity/forex` | Cross-rate matrix, pair detail with spot trend and range, majors strength heatmap, and a central bank monitor. If live data is unavailable, the screen labels the values as sample data. |
| Crypto | `/equity/crypto` | Crypto command centre with modules for market board, movers, index monitor, sector rotation (L1, DeFi, AI and more), heatmap, derivatives, DeFi and correlation. Shows dominance and 24h breadth. Includes Nano (`XNO-USD`). **Open Chart** opens the coin in the Chart Workstation. Derivatives shows Binance futures funding, open interest and liquidations; if Binance is unreachable it shows spot-based estimates and says so. |
| Bonds | `/equity/bonds` | Bond screener (rating, issuer type), IG vs HY spread summary and timeline, and a rating migration tracker. **No bond price feed is wired in, so this screen always shows illustrative sample data** and labels it that way. |
| Yield Curve | `/equity/yield-curve` | US Treasury curve with historical comparison curves, inversion detection, per-maturity changes, and 2s10s spread history. Without `FRED_API_KEY` it uses a few Yahoo Treasury indices or sample data, labelled on screen. |
| ETF | `/equity/etf-analytics` | ETF holdings viewer, fund-flow tracker, and holdings overlap between several ETFs. |
| Mutual Funds | `/equity/mutual-funds` | Indian mutual funds (AMFI data): search, top funds, compare up to 5, category rankings, rolling returns, SIP calculator, fund overlap, and adding a fund holding to your portfolio. |

---

## Research

| Screen | Route | What it does |
|---|---|---|
| Security Hub | `/equity/security`, `/equity/security/:ticker` | Company workspace with tabs: Overview (snapshot, valuation ratios, consensus, classification), Financials, Chart (with compare), News, Ownership (holders and insider transactions, promoter/FII/DII split where available), Estimates, Peers (KPI comparison, value chain), ESG, Tape, Insider and Filings (growth/headwinds summary, concall summaries, guidance tracker, reverse DCF). **Export report** downloads a report. Fields the provider doesn't supply say so. |
| Screener | `/equity/screener` | Library, custom-rule, custom-formula, saved and public screens across markets, including S&P 500 and Nasdaq 100. Results show as a table, split view, charts, map, scatter or scores, with a company detail drawer and an AI brief of the top results. Missing fundamentals are left blank and listed as unavailable, never filled in. **Screen monitoring** re-checks a saved screen daily or weekly, records entries and exits, and can create a research dossier. Checks only run while the app is running. |
| Factors | `/equity/factors` | Top-quintile ideas by value, momentum, quality, low-vol and composite factor scores, with a radar chart and the reason each stock ranks where it does. |
| Insider | `/equity/insider` | Recent insider trades, top buyers and sellers, cluster buys, a value ladder and 30-day flow totals. Trades appear only after exchange (NSE/BSE) or SEC filings have been ingested. No sample data is shown. |
| Dividends | `/equity/dividends` | Upcoming ex-dates for the next 30 days, projected portfolio dividend income, per-stock history, and dividend "aristocrats". India data comes from NSE corporate-action filings, so the lists are empty when that source is unavailable. |
| Earnings | `/equity/earnings` | Earnings calendar by month with symbol filter, estimate/actual EPS and surprise, plus a results tracker view. |
| Intelligence | `/equity/intelligence-timeline` | One timeline for a ticker and market: news, alerts, corporate events, insider flow, earnings, model signals, ideas and validated runs. You can add an alert from this screen. |
| Research dossiers | `/equity/research-dossiers` | Write an investment thesis and attach sourced evidence (supporting/opposing). Each change is saved as a revision. The app can watch SEC/NSE filings for changes to a dossier, and you can ask the agent about it, export an evidence snapshot, or create or revoke a read-only share link (`/research/shared/:token`). |
| Research Library | `/equity/research` | Quant knowledge base: search indexed papers, ingest from arXiv by query, or add an article/PDF URL. |
| Sector Rotation | `/equity/sector-rotation` | Sector rotation map (RRG-style) and a themes board. |
| Relative Strength | `/equity/rs` | RS rankings (1–99 percentile of weighted 3/6/9/12-month returns), NSE sector RS, RS line vs price against NIFTY 50, and RS leaders at new highs. |

---

## Charts

| Screen | Route | What it does |
|---|---|---|
| Workstation | `/equity/chart-workstation` | Multi-pane chart workstation. Layouts from 1x1 up to 3x3, plus add pane, 4-timeframe preset, custom split, and maximize/restore. Timeframes are 1m, 5m, 15m, 1h, 1D, 1W and 1M. Each pane has indicators, drawing tools, volume profile, chart alerts and replay. Panes can be linked so they share the symbol, interval or date range, and the crosshair stays in sync across panes. Compare symbols in absolute price or %. There is an OpenScript editor and preview. Save, snapshot and restore workspaces, save a default, use templates, share a link, or export JSON. The detailed controls are behind **Show/Hide Controls** so the chart has room at normal window sizes. Deep link: `?symbol=XNO-USD` loads that symbol into the active pane. |
| Launchpad | `/equity/launchpad` | Free-form grid of panels (chart, watchlist, news, alerts, portfolio, risk, market pulse and more) with a template gallery (built-in and your own, stored in the browser). `Ctrl+1`–`9` focuses a panel. Panels can be popped out into their own window (`/equity/launchpad/popout`). |
| Compare | `/equity/compare` | Two charts side by side with a relative-performance overlay and a table comparing fundamentals and returns. |
| Multi-TF | `/equity/mta` | Four linked timeframes for one symbol (Position, Swing, Day trade, Scalp presets) with crosshair sync and a trend summary against EMA20. |
| DOM | `/equity/dom` | Depth-of-market ladder with time & sales. **No live depth provider is connected, so the order book is synthetic** and marked SYNTHETIC. |
| Tape | `/equity/tape` | Time & sales tape reader with a micro-trend sparkline. |

---

## Derivatives (F&O)

The F&O screens cover the NSE F&O universe. Live open interest needs a Zerodha Kite key and a daily access token (see [Data Providers](Data-Providers)).

| Screen | Route | What it does |
|---|---|---|
| Option Chain | `/fno` | Option chain with a strike-range filter, ATM marker, OI change colouring, strike summary bar, and OI by strike. |
| Greeks | `/fno/greeks` | Greeks heatmap, delta exposure and gamma exposure (GEX). |
| Futures | `/fno/futures` | Underlying price chart with F&O markers (ATM, PCR, max pain, support, resistance) and futures contract quotes. The chart shows the underlying, not a futures contract. |
| OI | `/fno/oi` | Max pain, support/resistance, OI buildup signals for calls and puts, and CE vs PE OI. |
| Strategy | `/fno/strategy` | Multi-leg strategy builder with presets, buy/sell legs, lots, a payoff chart at expiry, net premium, max profit/loss, risk/reward and breakevens. |
| PCR | `/fno/pcr` | Current PCR by OI and volume, a 30-day trend, and PCR by strike. |
| Flow | `/fno/flow` | Unusual options activity from the current chain snapshot (refreshes every 60s), filtered by type, expiry and minimum premium. This is a heuristic on snapshots, not executed trades. Historical flow isn't available. |
| F&O Heatmap | `/fno/heatmap` | OI and IV-rank heatmap across the NSE F&O universe. Click a tile to open its option chain. The first load after a quiet period can take up to about 20 seconds, and tiles fill in as they arrive. |
| Expiry | `/fno/expiry` | Days to expiry, ATM IV, max pain, PCR, support/resistance zones, and a comparison table across tracked NSE symbols. |
| Greeks Calc | `/equity/option-greeks` | Black-Scholes calculator: price, delta, gamma, vega, theta, rho, and implied-volatility estimate from a market price. |
| F&O About *(not in the rail)* | `/fno/about` | Same product dossier as About. |

---

## Portfolio

| Screen | Route | What it does |
|---|---|---|
| Portfolio | `/equity/portfolio` | Holdings with value, P&L, weight, contribution, sector, days held, next earnings and an F&O flag. Add holdings manually or import them (CSV / Kite). Also shows allocation, a benchmark overlay, risk metrics, correlation, dividends, tax lots, attribution, an AI briefing, and a mutual-fund mode. Holdings with no live price are left out of value and P&L, and the screen says how many. |
| Portfolio Lab | `/equity/portfolio/lab` | Define reusable portfolios: universe, benchmark, rebalance frequency, weighting (equal, vol target, risk parity), max weight, cash buffer. There is also a leaderboard. Each portfolio has a detail page where you run it (`/equity/portfolio/lab/portfolios/:id`) and a run report (`/equity/portfolio/lab/runs/:runId`) with equity vs benchmark, drawdown, rolling Sharpe and volatility, contributions, holdings and turnover, correlation, monthly returns and a tear-sheet. |
| Blends *(not in the rail)* | `/equity/portfolio/lab/blends` | Combine several strategies with weights (weighted returns or weighted signals). Blends can be saved and deleted. |
| Optimizer | `/backtesting/portfolio-optimizer` | Mean-risk, HRP and Black-Litterman optimization. Choose the covariance estimator, objective, risk measure and weight bounds. Results include an efficient frontier, optimal weights, risk contribution, cluster structure and per-asset metrics. |
| Paper | `/equity/paper` | Paper trading. Create virtual portfolios in a base currency and place simulated market, limit and stop orders. Orders go through paper execution checks. Shows positions, pending orders (cancellable), trade blotter and performance. No orders are sent to a broker. |
| Journal | `/equity/journal` | Trade journal with entries, strategy/emotion filters, analytics (win rate, profit factor, expectancy, equity curve, calendar heatmap, by strategy and by day) and tags. |
| Position Sizer | `/equity/position-sizer` | Position sizing in the browser: fixed fractional, Kelly, ATR-based, and volatility target. Shows risk/reward and a summary. |
| Shadow | `/equity/shadow-account` | Reads your closed journal trades to score behavioural biases, extract rules from them, and compare your actual results with a rule-following "shadow" account. Needs enough closed trades to work. |
| Alerts | `/equity/alerts` | Multi-condition alerts with cooldowns, trigger limits and expiry. You can pause, resume, test or delete an alert. There is an alert history and a filings watch. Delivery goes to a webhook, Telegram or Discord, with defaults set on this screen. |

---

## Quant (backtesting and model lab)

| Screen | Route | What it does |
|---|---|---|
| Backtesting | `/backtesting` | Backtesting console. Pick a ticker and market (NSE, BSE, NYSE, NASDAQ, AMEX), a data timeframe (Daily, 1 Hour, 15 Min, 5 Min, 1 Min), a date range and a model. Built-in models include SMA/EMA crossover, z-score mean reversion, 20-day breakout, RSI, MACD, Bollinger, dual momentum, VWAP reversion, Supertrend, Ichimoku, triple EMA, premarket + ORB breakout and a jump-volatility model, or you can write a custom Python script. You can set the execution profile (slippage, spread, impact, volume participation). Results include price chart, equity curve, drawdown, monthly returns, rolling metrics, trade analysis, compare, 3D surface, robustness, parameter sweep and an AI assessment. **Intraday limits:** 1m bars cover the last 7 days, 5m and 15m the last 59 days, 1h the last 180 days. An earlier start date is moved forward. Unknown tickers return an error. **Use simulated prices if real data is unavailable** is off by default. When you turn it on and no real prices exist, the run uses a simulated series and is marked **SIMULATED** in the result and logs. |
| Model Lab | `/backtesting/model-lab` | Experiment registry. Create experiments with a model key, universe, benchmark, cost profile and tags, and see a model leaderboard. Each experiment's page (`/backtesting/model-lab/experiments/:id`) runs it and has walk-forward validation and a bounded parameter sweep. The run report (`/backtesting/model-lab/runs/:runId`) shows metrics, equity vs benchmark, drawdown, rolling Sharpe, monthly heatmap, return histogram, worst drawdowns, a trade audit, a Monte Carlo robustness check (1,000 simulations) and a tear-sheet. |
| Model compare *(not in the rail)* | `/backtesting/model-lab/compare` | Compare 2–6 runs: a metric table with Pareto highlighting, stacked equity and drawdown curves, and scatter plots. |
| Governance | `/backtesting/model-governance` | Register run metadata (data version, code hash), compare runs, and promote a model to staging. |
| Algo Framework | `/backtesting/algorithm-framework` | Build a strategy in four stages: alpha model, portfolio construction, risk overlay and execution. Backtest it against a benchmark and see signals and current weights. |
| Stat Lab | `/equity/stat-lab` | Statistical tests (statsmodels): forecasting, cointegration, stationarity (ADF, KPSS, Hurst), decomposition, CAPM regression, ACF/PACF, Granger causality and volatility regimes. |
| Pair Trading | `/equity/pair-trading` | Cointegration test for two symbols, spread and z-score bands, a backtest equity curve, and a pair scan across a universe. |
| Alpha Zoo | `/equity/alpha-zoo` | Browse formula-based factors by zoo and category. Evaluate a basket and rank factors by IC, IR, rank-IC and hit rate. |
| Research Autopilot | `/equity/research-autopilot` | State a hypothesis, set acceptance criteria and run the loop. The result is a verdict with the backtest, regime attribution, permutation significance, factor exposure and a robustness scorecard (PSR/DSR). Hypotheses can be saved. |
| Strategy Export | `/equity/strategy-export` | Generate Pine Script or MQL5 code from a strategy preset, then copy or download it. |

---

## Risk & Ops

| Screen | Route | What it does |
|---|---|---|
| Risk | `/equity/risk` | Risk engine with tabs for Overview (EWMA volatility, beta, marginal contribution to risk, PCA factor exposures, sector concentration, exposure heatmap, rolling correlations), Factor attribution (exposures, style box, return waterfall, rolling betas), Stress test, and Portfolio. Includes AI risk insights. |
| Correlation | `/equity/correlation` | Correlation matrix for up to 20 symbols (presets include your portfolio), rolling correlation for a pair, hierarchical clusters, the least-correlated pairs and a dendrogram summary. |
| Cockpit | `/equity/cockpit` | Analyst desk for one focus ticker: quote, portfolio value and day P&L, risk, a priority stack (risk, alerts, catalysts, news shocks, movers, model signals), consensus, peers and coverage queue, sentiment sources, and an AI portfolio briefing. Panel order follows the workspace preset. |
| OMS | `/equity/oms` | Order ticket that runs compliance checks (restricted list, position and ADV limits). It records each order as accepted or rejected, lets you restrict or lift symbols, and keeps an audit log. Orders are stored in the app's OMS and are not sent to a broker. |
| Ops | `/equity/ops` | Operations console with Trader, Quant, PM, Risk and System tabs. **Working:** engage or release the order circuit breaker (while it is engaged, every new OMS order is rejected), halt or resume kill switches, view feed health (feed state, Kite stream, WebSocket clients and subscriptions) and data quality. Some buttons only link elsewhere: batch backtest opens Backtesting, rebalance opens the Optimizer, performance report opens Reports, concentration and stress tests open Risk. **Disabled, with the reason shown:** Flatten All (no broker position feed is connected), Cancel Pending (the OMS has no order-cancel endpoint yet; use the circuit breaker instead), and Deploy model to production (model deployment isn't connected). |
| Data Quality | `/equity/data-quality` | Provider availability and per-symbol feed freshness, with session calendars and a filter for feeds that need attention. A closed market session is shown separately from a stale feed. |
| Reports | `/equity/reports` | Schedule daily or weekly reports (tearsheet, market status, bulk deals, block deals) by email. Schedules can be paused or deleted. Email is sent only when SMTP is configured on the server. |

---

## System

| Screen | Route | What it does |
|---|---|---|
| Plugins | `/equity/plugins` | Plugin gallery: search the plugins it finds and open one for its author, version, entry point and permissions. Admins can enable, disable or reload a plugin. Reload re-imports the code and keeps a disabled plugin disabled. There is no plugin marketplace yet. See [Plugins](Plugins). |
| Saved Views | `/equity/saved-views` | All saved views. A saved view stores page filters, the selected ticker, active tabs, chart layout, table state and shell preset from supported pages, and can be restored later. |
| Settings | `/equity/settings` | Data providers (status, what each key unlocks, test connection; admins can set keys), language, UI defaults (display currency, polling, news refresh), appearance (density, text size, scanlines, themes Terminal Noir / Classic Bloomberg / Light Desk / custom accent, HUD overlay, ticker tape), simple price alerts, scheduled reports (shows a notice when SMTP isn't configured), **data export** of watchlist, positions, trades, screening results and backtest trades as **CSV, XLSX or PDF**, and the stored backtest data catalog. |
| Account | `/account` | Profile: name, display name, timezone, language, location, desk focus, risk profile, trading style, notification mode, avatar and bio. Shows profile completion and session activity, and can export a profile bundle. The profile is saved in the browser. |
| About | `/equity/stocks/about` | Product dossier: build and commit info, platform statistics, tech stack, module registry and quick navigation. |

---

## Sign-in and sharing

| Screen | Route | What it does |
|---|---|---|
| Sign in | `/login` | Sign in. Language can be switched here. |
| Register | `/register` | Create an account. |
| Forgot access | `/forgot-access` | Access recovery. |
| Shared research | `/research/shared/:token` | Read-only snapshot of a research dossier. No sign-in needed. Private portfolio and run details are excluded. |

Older short URLs (`/screener`, `/portfolio`, `/watchlist`, `/model-lab`, `/portfolio-lab`, `/cockpit`, `/reports` and others) redirect to the routes above.
