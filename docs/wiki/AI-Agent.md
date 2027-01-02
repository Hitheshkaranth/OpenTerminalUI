# AI Agent

The agent is a research console. You ask about a stock, a portfolio or an idea; it calls the terminal's own data and analysis tools, then writes an analysis of whether the stock looks worth buying, with every figure traced back to the tool result it came from. It is an analyst, not a broker: it never places trades. It can suggest small housekeeping changes, such as adding a stock to a watchlist, setting an alert or saving a research note, and those wait for you to accept them.

Answers are research, not investment advice. Check the sources before relying on a figure.

---

## Opening the console

| How | Notes |
|---|---|
| `Ctrl+J` (`Cmd+J` on macOS) | Toggles the console from any screen |
| Agent button in the footer status bar | Same toggle |

The console opens as a side panel. A layout selector switches between **Side panel**, **Dock beside research** and **Expanded research**.

It is screen-aware: the stock you have open becomes the default subject (shown as a chip in the header), so "is this worth buying?" refers to that stock. Selected symbols, a selected portfolio or an open research dossier are passed as context and listed under the header.

---

## How it analyses a stock

A standard run is a tool-using loop. The model decides which tools to call, reads the results and either calls more tools or writes the answer. The loop is capped at 12 steps (24 for the API-only `deep` mode); the step trace streams into the chat while it works.

### Tools it can call

All tools are defined in `backend/agent/tools/`. The same registry backs the MCP server.

| Area | Tools |
|---|---|
| Market and company | `get_stock_snapshot`, `compare_stocks`, `get_cross_asset_quote`, `get_market_depth`, `get_sector_heatmap`, `get_etf_profile`, `get_shareholding_pattern`, `get_insider_activity`, `get_dividend_history`, `get_corporate_events`, `get_upcoming_events` |
| Technicals and screening | `analyze_technicals`, `scan_setups`, `agent_scan`, `screen_stocks` |
| News, filings and research | `get_news_sentiment`, `search_company_filings`, `search_research`, `get_research_dossier` |
| Macro | `get_economic_calendar`, `get_yield_curve` |
| Derivatives | `get_option_chain`, `analyze_option_greeks`, `get_fno_flow`, `get_futures_curve` |
| Backtesting | `backtest_symbol`, `backtest_basket`, `validate_backtest` (permutation and multi-window robustness), `analyze_pair_trade` |
| Portfolio and risk | `get_portfolio`, `get_paper_positions`, `get_portfolio_risk`, `get_exposure_breakdown`, `get_correlation_matrix`, `run_stress_test`, `run_factor_analysis`, `optimize_portfolio`, `analyze_execution_quality`, `get_trade_size` |
| Your workspace | `get_watchlists`, `get_alerts`, `get_provider_status` |
| Suggestions (need your OK) | `propose_journal_entry`, `propose_watchlist_add`, `propose_watchlist_remove`, `propose_screener_alert` |

`get_trade_size` is advisory: it estimates a position size for a paper portfolio from a stop you specify and creates nothing.

### Sources and the "Ground truth" check

Every tool result is recorded as a numbered source with its tool, arguments, provider, data quality and as-of time. After the answer is written, a deterministic check (no second LLM) pairs each figure in the text with the source values (`backend/agent/grounding.py`):

| Label | Meaning |
|---|---|
| verified | The figure matches a source value, allowing for the rounding shown |
| mismatch | The text names a metric whose source value is different |
| unsourced | No tool result contains the figure (computed or unsupported) |

The panel under the answer shows "N/M figures verified", mismatches, unsourced figures, figures that came from low-quality data (`synthetic`, `unavailable`, `unreported`), stale sources and cases where two sources disagree. Hover a figure to see which source it matched.

### Modes

Toggles in the console header choose the mode for the next message:

| Mode | What it does | Enable with |
|---|---|---|
| Standard | Tool-using analysis (default) | – |
| Debate | Fundamental, sentiment and technical analysts feed a bull and a bear researcher; a portfolio-manager role writes a verdict line `DECISION: BUY/HOLD/SELL`, a 0–100 conviction score and a one-sentence rationale. The verdict is a research conclusion, not an order | `AGENT_DEBATE_ENABLED=true` |
| Strategy Lab | Fixed-symbol SMA research with a frozen holdout, expanding walk-forward tests and repeated-test accounting. Capped by `AGENT_STRATEGY_LOOP_MAX_ROUNDS` (default 3) | `AGENT_STRATEGY_LOOP_ENABLED=true` |
| Screener | Which built-in screens a stock qualifies for, and why it is in or out | on by default (`AGENT_SCREENER_ENABLED`) |
| Ensemble | Several investor personas analyse a basket of symbols | – |

**Evidence cutoff (UTC):** before the first message of a thread you can pick a past date. The run then uses only source-dated fundamentals, news and filings up to that date, and the other modes are disabled. Start a new thread to change the date.

### Suggestions

Suggestion tools add a card to the chat; nothing changes until you accept it, and you can dismiss it. They only touch your own research data:

- Journal suggestions store a research note.
- Watchlist and screener-alert suggestions change your watchlists and alerts.

### Memory and threads

Conversations are saved as threads (**Threads** / **New thread** in the header). Symbol-scoped notes and reflections are kept in a memory panel. The model sees the most recent turns within a 24,000-character budget; the stored thread keeps everything.

---

## Runs: stop, recover, export

Each request is a persisted run (`POST /api/agent/runs`, then `GET /api/agent/runs/{id}/stream` over SSE). Runs survive a browser disconnect.

| Button | What it does |
|---|---|
| Stop run | Cancels a pending or active run |
| Reconnect / replay | Replays the run's recorded events and follows it if still running |
| Resume interrupted run | Restarts an interrupted, cancelled or failed run from its stored request, reusing tool calls that already finished with the same arguments. The prose may differ; uncertain writes are never repeated |
| Export run evidence | Downloads a JSON bundle with the request, provider/model, every event, tool arguments and full tool results. It contains no API keys |

A worker holds a lease with a 10-second heartbeat; after 90 seconds without one the run counts as interrupted. Full details: [docs/AGENT_RUNTIME.md](https://github.com/Hitheshkaranth/OpenTerminalUI/blob/main/docs/AGENT_RUNTIME.md).

---

## LLM providers

The agent talks to any OpenAI-compatible chat endpoint. `backend/services/llm/factory.py` supports seven providers:

| `AGENT_PROVIDER` | Endpoint | Key | Model setting |
|---|---|---|---|
| `openrouter` (default) | `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`) | `OPENROUTER_API_KEY` | `AGENT_MODEL` (default `openai/gpt-oss-20b:free`), with `AGENT_FALLBACK_MODELS` tried on 429/404 |
| `aimlapi` | `https://api.aimlapi.com/v1` (fixed) | `AIMLAPI_API_KEY` | `AIMLAPI_MODEL` (default `openai/gpt-4.1-mini`) |
| `martllm` | `https://api.martllm.com/v1` (fixed) | `MARTLLM_API_KEY` | `MARTLLM_MODEL` (default `deepseek/deepseek-v4.1-flash`) |
| `trustedrouter` | `https://api.trustedrouter.com/v1` (fixed) | `TRUSTEDROUTER_API_KEY` | `TRUSTEDROUTER_MODEL` (default `deepseek/deepseek-v4-flash`) |
| `aiapi_network` | `https://api.aiapi.network/v1` (fixed) | `AIAPI_NETWORK_API_KEY` | `AIAPI_NETWORK_MODEL` (default `deepseek-v4.1-flash`) |
| `voight` | `https://gateway.voight.xyz/v1` (fixed) | `VOIGHT_API_KEY` | `VOIGHT_MODEL` (default `qwen/qwen4-35b-a3b`) |
| `quicksilverpro` | `https://api.quicksilverpro.io/v1` (fixed) | `QUICKSILVERPRO_API_KEY` | `QUICKSILVERPRO_MODEL` (default `deepseek-v4.1-flash-1214`) |
| `lmstudio` | `LM_STUDIO_BASE_URL` (default `http://localhost:1234/v1`) | `LM_STUDIO_API_KEY` (optional, for gateways such as vLLM that need a bearer token) | `LM_STUDIO_MODEL` |
| `gemini` | Google's OpenAI-compatible endpoint | `GEMINI_API_KEY` | `AGENT_MODEL` (e.g. `gemini-2.0-flash`) |
| `openai` | `https://api.openai.com/v1` | `OPENAI_API_KEY` | `AGENT_MODEL` |

### How the provider is chosen

1. `OPENTERMINALUI_AGENT_PROVIDER`, then `AGENT_PROVIDER`, then `agent_provider` in `backend/config/settings.yaml`.
2. If none is set, OpenRouter, except when an AI/ML API key is the only hosted LLM key present (no OpenRouter, OpenAI or Gemini key). Then `aimlapi` is picked automatically. `martllm`, `atlascloud`, `trustedrouter`, `aiapi_network`, `voight` and `quicksilverpro` are never auto-picked; set `AGENT_PROVIDER` to the one you want.
3. A run can name its own `provider`/`model` through the API; the console uses the server default and shows the model handling the request as a chip in the header.

Most variables also accept an `OPENTERMINALUI_` prefix, which wins over the plain name.

Admins can set `OPENROUTER_API_KEY`, `AIMLAPI_API_KEY`, `MARTLLM_API_KEY`, `ATLASCLOUD_API_KEY`, `TRUSTEDROUTER_API_KEY`, `AIAPI_NETWORK_API_KEY`, `VOIGHT_API_KEY`, `QUICKSILVERPRO_API_KEY` and `LM_STUDIO_BASE_URL` from **Settings → Data Providers**; these apply without a restart.

**Docker Compose:** the backend container receives the variables listed under the `backend` service in `docker-compose.yml`, which pass through every model key above (`OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `AIMLAPI_API_KEY`, `AIMLAPI_MODEL`, `MARTLLM_API_KEY`, `MARTLLM_MODEL`, `ATLASCLOUD_API_KEY`, `ATLASCLOUD_MODEL`, `TRUSTEDROUTER_API_KEY`, `TRUSTEDROUTER_MODEL`, `AIAPI_NETWORK_API_KEY`, `AIAPI_NETWORK_MODEL`, `VOIGHT_API_KEY`, `VOIGHT_MODEL`, `QUICKSILVERPRO_API_KEY`, `QUICKSILVERPRO_MODEL`, the `LM_STUDIO_*` and `AGENT_*` settings) from `.env`. `AGENT_PROVIDER` is passed through empty unless you set it, so the AI/ML API auto-pick works in Docker too. Note that `.env.example` sets `AGENT_PROVIDER=openrouter`; clear it to use the auto-pick.

### Other AI features

Filings analysis, news emotion, and the stock-briefing, backtest and risk explanations use the same provider factory. The natural-language query endpoint (`POST /api/ai/query`) is older: it tries LM Studio first (when `LM_STUDIO_ENABLED`), then OpenAI (`AI_PROVIDER=openai` with `OPENAI_API_KEY`), then Ollama (`OLLAMA_BASE_URL`). When no model is reachable, features that have one fall back to deterministic engines (lexical filings extraction, FinBERT or lexical sentiment) and say so.

---

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `AGENT_PROVIDER` | `openrouter` | Provider, see above |
| `AGENT_MODEL` | `openai/gpt-oss-20b:free` | Model for OpenRouter, OpenAI and Gemini |
| `AGENT_FALLBACK_MODELS` | see `.env.example` | Comma-separated OpenRouter fallbacks |
| `AGENT_DISABLE_MODEL_FALLBACKS` | `false` | Turn the fallback chain off |
| `AGENT_MODELS_TOOL_USE`, `AGENT_MODELS_REASONING`, `AGENT_MODELS_GENERAL` | see `settings.py` | Per-phase OpenRouter model lists |
| `AGENT_MAX_TOKENS` | `4096` | Per-turn token budget |
| `OPENTERMINALUI_AGENT_TIMEOUT_SECONDS` | `120` | Per-request LLM timeout |
| `OPENTERMINALUI_AGENT_MAX_STEPS` / `OPENTERMINALUI_AGENT_DEEP_MAX_STEPS` | `12` / `24` | Tool-loop step caps |
| `AGENT_DEBATE_ENABLED` | `false` in code, `true` in `.env.example` and Compose | Allow Debate mode |
| `AGENT_DEBATE_ANALYST_MAX_STEPS` | `4` | Step cap per debate analyst |
| `AGENT_STRATEGY_LOOP_ENABLED` | `false` in code, `true` in Compose | Allow Strategy Lab |
| `AGENT_STRATEGY_LOOP_MAX_ROUNDS` | `3` | Strategy Lab iteration cap |
| `AGENT_SCREENER_ENABLED` | `true` | Allow Screener mode |
| `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL` | – | OpenRouter |
| `AIMLAPI_API_KEY`, `AIMLAPI_MODEL` | –, `openai/gpt-4.1-mini` | AI/ML API |
| `MARTLLM_API_KEY`, `MARTLLM_MODEL` | –, `deepseek/deepseek-v4.1-flash` | MartLLM |
| `ATLASCLOUD_API_KEY`, `ATLASCLOUD_MODEL` | –, `deepseek-ai/deepseek-v4-flash` | Atlas Cloud |
| `TRUSTEDROUTER_API_KEY`, `TRUSTEDROUTER_MODEL` | –, `deepseek/deepseek-v4-flash` | TrustedRouter |
| `AIAPI_NETWORK_API_KEY`, `AIAPI_NETWORK_MODEL` | –, `deepseek-v4.1-flash` | AI API (aiapi.network) |
| `VOIGHT_API_KEY`, `VOIGHT_MODEL` | –, `qwen/qwen4-35b-a3b` | Voight |
| `QUICKSILVERPRO_API_KEY`, `QUICKSILVERPRO_MODEL` | –, `deepseek-v4.1-flash-1214` | QuickSilver Pro |
| `GEMINI_API_KEY` | – | Gemini |
| `OPENAI_API_KEY` | – | OpenAI |
| `LM_STUDIO_BASE_URL`, `LM_STUDIO_MODEL`, `LM_STUDIO_API_KEY` | `http://localhost:1234/v1`, `google/gemma-4-26b-a4b`, – | Local or self-hosted OpenAI-compatible server |
| `LM_STUDIO_ENABLED` | `true` | Master switch for the local-model path in older AI features |
| `OPENTERMINALUI_LM_STUDIO_TIMEOUT_SECONDS` | `240` (from `settings.yaml`) | Timeout for slow local models |

---

## MCP server

The same tools are available to external MCP clients (for example Claude Desktop or Claude Code):

- stdio: `python -m backend.mcp`
- HTTP: `/api/mcp/...`, authenticated per request with an `X-API-Key` header bound to a user.

Each API key is scoped to its user. Keys without write permission see only read-only tools; with write permission, the suggestion tools still only create suggestions that a person accepts in the app.

---

## Limits

- The answer is only as good as the data. Where a provider is blocked, rate-limited or missing a key, tools return labelled `delayed`, `cached`, `synthetic` or `unavailable` data, and the Ground truth panel flags figures that came from it.
- Free OpenRouter models are often rate-limited or retired. If runs fail, set a different `AGENT_MODEL` or use a local model.
- Prompts are limited to 50,000 characters.
- Resume reuses evidence; it is not a bit-for-bit replay of the model.
- Debate runs several LLM calls per request (three in parallel on hosted providers, one at a time on local servers, free models and Gemini).
- Strategy Lab and experiments are single-instrument SMA research.
- The browser remembers only the latest unfinished run for the current tab session; closing the tab clears that, while server-side exports remain.
- Answers are not translated by the interface. See [Language](Language).
