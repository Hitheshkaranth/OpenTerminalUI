# Data Providers

OpenTerminalUI runs without any API keys. It falls back to free public sources (Yahoo Finance, NSE's public site, CoinGecko, AMFI, SEC EDGAR, FXMacroData public data), and every quote it shows says where it came from and how fresh it is. Keys you add unlock better or real-time sources.

All keys are optional and live in the single root `.env`. Copy `.env.example`, run `make keys` for a guided wizard, or set them as an admin in **Settings → Data Providers**.

## Provider summary

| Provider | Covers | Keys | Notes |
|---|---|---|---|
| **Zerodha Kite** | India NSE/BSE: real-time ticks over WebSocket, quotes, historical bars, holdings/positions import | `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_ACCESS_TOKEN` | Needs a Zerodha account and Kite Connect app. The access token expires daily (see below) |
| **NSE India (public site)** | India quotes, option chain, corporate actions, shareholding, bulk/block deals, market status, results calendar | none | Free. Often blocks automated or datacenter requests (see below) |
| **BSE (public API)** | Scrip list and corporate actions for the results calendar | none | Free |
| **Yahoo Finance** | Global quotes and history, India `.NS` history, forex (`EURUSD=X` …), commodities (`CL=F` …), crypto fallback, news for tracked tickers | none | Free. Labelled delayed (about 15 min) |
| **Alpaca** | US bars and quotes. Live US ticks over the IEX WebSocket on `/api/ws/us-quotes` | `ALPACA_API_KEY`, `ALPACA_SECRET_KEY`; options `ALPACA_FEED` (default `iex`), `ALPACA_ADJUSTMENT` (default `raw`) | Primary US source when keys are set |
| **Financial Modeling Prep (FMP)** | US fundamentals, earnings and estimates, analyst consensus, peers, US option chains, history fallback, news | `FMP_API_KEY` | Free plan hits HTTP 429 under normal use (see below). Some endpoints return 402 on lower tiers and are skipped |
| **Finnhub** | Real-time US ticks over WebSocket, company profiles, US news, candle fallback | `FINNHUB_API_KEY`; `FINNHUB_WS_ENABLED` (default `true`) | WebSocket is disabled for the session after an auth failure |
| **FRED** | Macro series and yield-curve history | `FRED_API_KEY` | Free key from the St. Louis Fed |
| **FXMacroData** | Economic calendar and macro indicators | `FXMACRODATA_API_KEY` (optional) | Public USD data works without a key |
| **CoinGecko** | Crypto spot quotes | none | Free. Yahoo is the fallback, and crypto history comes from Yahoo |
| **Binance USD-M futures** | Crypto derivatives: funding (normalised to 8 h) and open interest for the 60 most-traded coin perpetuals, polled every 60 s; liquidations from the `!forceOrder` stream | none | Free public data. Blocked in some regions (e.g. the US); then the panel falls back to labelled estimates. Turn off with `BINANCE_DERIVATIVES_ENABLED=false` |
| **AMFI / MFAPI** | Indian mutual fund NAVs and history | none | Free |
| **SEC EDGAR** | US filings (10-K, 10-Q, 8-K) for filings analysis and Q&A | none | Free |
| **Google News RSS** | Free-form news search | none | Free |
| **Alpha Vantage** | Adapter available (delayed) | `ALPHA_VANTAGE_API_KEY` | Not in any default adapter chain |
| **AssetFeed** | Social mention counts for the optional `unusual_mentions_detector` plugin only | `ASSETFEED_API_KEY` | Plugin stays idle without a key. See [Plugins](Plugins) |

Market coverage at a glance:

| Market | Without keys | With keys |
|---|---|---|
| India equities | NSE public site, then Yahoo `.NS` | Kite live ticks, quotes and history |
| India F&O | NSE public option chain (may be blocked) | Kite ticks for subscribed contracts |
| US equities | Yahoo (delayed) | Alpaca and/or Finnhub live ticks, Alpaca/FMP/Finnhub history, FMP fundamentals |
| Crypto | CoinGecko quotes, Yahoo history | same |
| Forex, commodities | Yahoo | same |
| Macro | FXMacroData public data | FRED series |
| Fundamentals | Yahoo quote summary, NSE metadata | FMP, Finnhub profiles |
| News | Yahoo (tracked tickers), Google News search | Finnhub, or FMP if no Finnhub key |

## Fallback order

There are three main paths. Each one tries sources in order and moves on when one fails or returns nothing.

### Quotes and snapshots (`backend/core/unified_fetcher.py`)

Quotes try the adapter chain for the symbol's exchange first:

The chains come from `backend/config/adapters.yaml` (set `ADAPTERS_CONFIG_PATH` to use another file):

| Exchange | Adapter chain |
|---|---|
| NSE, BSE | Kite adapter (Kite quote if a token is set, else NSE), then Yahoo |
| NASDAQ, NYSE, AMEX | Alpaca, then Yahoo |
| CRYPTO | Crypto adapter (CoinGecko, then Yahoo), then Yahoo |

If the chain returns nothing, the fetcher tries in turn: Kite (Indian symbols, if configured), NSE (Indian symbols), Yahoo, FMP.

Each adapter slot has a circuit breaker. After 3 consecutive failures it is skipped for 30 s.

Stock snapshots call NSE (Indian symbols), Yahoo quote summary, FMP and Finnhub in parallel, then merge the fields.

### Charts

OHLCV for charts comes from `backend/providers/chart_data.py`.

Requests with a period or start/end use the tiered OHLCV cache first, then fetch missing ranges:

- **India:** Kite historical, then FMP (if key), then Finnhub (if key), then Yahoo.
- **US:** Alpaca (if both keys), then FMP (if key), then Finnhub (if key), then Yahoo.

The older chart path (no explicit range) uses the adapter chain, then Yahoo, then FMP.

### Live ticks

- `/api/ws/quotes`: Kite WebSocket for NSE/BSE/NFO symbols and Finnhub WebSocket for US symbols. Any subscribed symbol neither stream covers is polled every 2 s and tagged `provider: "polling"`.
- `/api/ws/us-quotes`: Alpaca IEX WebSocket primary, Finnhub WebSocket secondary. It switches to Finnhub when Alpaca is unhealthy, drops duplicate trades, and sends `provider_health` messages.

See [Architecture](Architecture#market-data-hub) for how ticks become candles.

## Provenance labels

Quotes and snapshots carry a provenance object (`backend/core/provenance.py`):

```json
{ "source": "yahoo", "quality": "delayed", "as_of": "…", "latency_ms": 212.4, "note": "Yahoo Finance (delayed ~15m)" }
```

| `quality` | Meaning | UI chip |
|---|---|---|
| `live` | Streaming or exchange-direct source: Kite, NSE, Finnhub, Alpaca | LIVE |
| `delayed` | Yahoo, FMP | DELAYED |
| `cached` | Served from cache, not fetched now | CACHED |
| `synthetic` | Generated placeholder data, not market data | SYNTHETIC |
| `unavailable` | No provider returned data | NO DATA |

The chip (`ProvenanceChip`) shows the label and source, and its tooltip shows the note and as-of time.

Places where data is synthetic or estimated, and labelled as such:

- **Order book / DOM** snapshots (`/api/ws/depth`, DOM ladder) are always generated and marked `synthetic`.
- **Heatmap** rows with no provider price are flagged `synthetic`, and the response counts them in `synthetic_count`.
- **Crypto derivatives** come from Binance futures (`source: "binance"`). Liquidations are counted from when the stream connected (`liquidations_since`, at most 24 h back), and Binance sends at most one per symbol per second, so they are a lower bound. When Binance is unreachable or its data is older than 10 minutes, the panel returns spot-based estimates with `source: "estimated"` and says so.
- **Backtests** can opt in to a simulated price series when no real prices exist. The result is labelled `data_source: "synthetic"`.
- **Shareholding** falls back to FMP institutional data (`source: "fallback"`) when NSE is unavailable or the symbol is not on NSE.
- The **mock adapter** exists for tests and demos. It is not in any default chain. If it is configured as primary, quotes are marked `synthetic`.

## Managing keys in Settings

Admins (role `admin`) manage keys in **Settings → Data Providers**:

| Endpoint | Purpose |
|---|---|
| `GET /api/providers/status` | Per-provider `configured` and status (`ok`, `degraded`, `down`, `unconfigured`), last success and last error. Yahoo and NSE get light network probes. FMP, Finnhub and Kite get real probes when configured |
| `GET /api/settings/provider-keys` | Which keys are set, masked (`ab…gh`), and whether each comes from `.env` or the process environment |
| `PUT /api/settings/provider-keys` | Save or clear keys |
| `POST /api/settings/provider-keys/test/{provider}` | The Settings **Test** button |

Keys that can be saved here: `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_ACCESS_TOKEN`, `ALPACA_API_KEY`, `ALPACA_SECRET_KEY`, `FMP_API_KEY`, `FINNHUB_API_KEY`, `FRED_API_KEY`, `OPENROUTER_API_KEY`, `AIMLAPI_API_KEY`, `MARTLLM_API_KEY`, `ATLASCLOUD_API_KEY`, `TRUSTEDROUTER_API_KEY`, `AIAPI_NETWORK_API_KEY`, `VOIGHT_API_KEY`, `INFRON_API_KEY`, `LM_STUDIO_BASE_URL`.

What happens when you save:

- Values are written to the root `.env`. A key already in the file is updated in place. New keys go under a `# managed by Settings → Data Providers` marker. The write is atomic, and `os.environ` is updated too.
- The response lists each key in one of three groups:
  - `applied_live`: picked up without a restart. These are `KITE_ACCESS_TOKEN`, `LM_STUDIO_BASE_URL`, `OPENROUTER_API_KEY`, `AIMLAPI_API_KEY`, `MARTLLM_API_KEY`, `ATLASCLOUD_API_KEY`, `TRUSTEDROUTER_API_KEY`, `AIAPI_NETWORK_API_KEY`, `VOIGHT_API_KEY`, `INFRON_API_KEY` and `FRED_API_KEY`.
  - `restart_required`: every other key, and any key you clear. FMP, Finnhub, Alpaca and Kite API key/secret clients read their keys when the backend starts.
  - `shadowed`: the saved value has no effect because a prefixed alias is set. Settings read `OPENTERMINALUI_<NAME>` before `<NAME>` for `FMP_API_KEY`, `FINNHUB_API_KEY`, `FRED_API_KEY`, `OPENROUTER_API_KEY`, `AIMLAPI_API_KEY`, `MARTLLM_API_KEY`, `ATLASCLOUD_API_KEY`, `TRUSTEDROUTER_API_KEY`, `AIAPI_NETWORK_API_KEY`, `VOIGHT_API_KEY`, `INFRON_API_KEY` and `LM_STUDIO_BASE_URL`. If `OPENTERMINALUI_OPENROUTER_API_KEY` is set, saving `OPENROUTER_API_KEY` is reported as shadowed. Remove the alias to use the saved value.
- Values containing newlines or longer than 512 characters are rejected. Placeholder values such as `your-api-key-here` count as not configured.

## Known realities

**Zerodha Kite needs a new access token every day.** Kite Connect tokens expire daily. To get a new one:

1. Open the URL from `GET /api/kite/auth/login-url` and log in.
2. Exchange the `request_token` with `POST /api/kite/auth/session`.
3. Save the resulting token as `KITE_ACCESS_TOKEN` in Settings or `.env`.

Without a valid token, Indian quotes fall back to NSE and Yahoo, and the Kite stream does not connect. `/metrics-lite` shows the last Kite stream status. A token saved from Settings takes effect without a restart: Kite clients read `KITE_ACCESS_TOKEN` each time they call Kite, and the stream picks it up on its next reconnect.

**NSE blocks automated requests, especially from Docker and cloud IPs.** NSE often answers datacenter and container traffic with HTTP 403. The NSE client refreshes its session once. After 3 consecutive blocks it opens a circuit breaker for 300 s and fails fast, so callers move straight to fallbacks. It also limits itself to about 3 requests per second and backs off on 429. Expect NSE-only features (option chain, corporate actions, shareholding, results calendar) to be degraded or labelled fallback in Docker. Running the backend on a home connection usually works better.

**FMP free plan hits 429.** The free plan runs out of quota under normal browsing. The client logs the status and returns empty results, so callers fall through to the next source. Peer lists are cached for 7 days to save quota. A 401 (bad key) disables FMP until restart. A 402 (endpoint not in your plan) skips that call only.

**Finnhub limits.** A 403 from Finnhub REST disables the REST client until restart. A 429 is logged and the call returns empty. On the WebSocket, a 401/403 disables the stream for the session. Other disconnects reconnect after 5 s. Finnhub's free plan limits how many symbols you can stream at once, so keep US subscriptions to what you are watching. The hub itself caps subscriptions at 100 symbols per browser connection and 2000 in total (`WS_MAX_SYMBOLS_PER_CONN`, `WS_MAX_TOTAL_SYMBOLS`).

**Yahoo is unofficial.** It needs a cookie and crumb, has no SLA, and is labelled delayed.

## AI model providers

AI features (the research agent, news emotion, filings analysis and summaries) use an OpenAI-compatible gateway selected by `AGENT_PROVIDER`:

| `AGENT_PROVIDER` | Keys |
|---|---|
| `openrouter` (default) | `OPENROUTER_API_KEY`, `AGENT_MODEL` (default `openai/gpt-oss-20b:free`), `AGENT_FALLBACK_MODELS` |
| `openai` | `OPENAI_API_KEY` |
| `gemini` | `GEMINI_API_KEY` |
| `aimlapi` | `AIMLAPI_API_KEY`, `AIMLAPI_MODEL` (default `openai/gpt-4.1-mini`) |
| `martllm` | `MARTLLM_API_KEY`, `MARTLLM_MODEL` (default `deepseek/deepseek-v4.1-flash`) |
| `atlascloud` | `ATLASCLOUD_API_KEY`, `ATLASCLOUD_MODEL` (default `deepseek-ai/deepseek-v4-flash`) |
| `trustedrouter` | `TRUSTEDROUTER_API_KEY`, `TRUSTEDROUTER_MODEL` (default `deepseek/deepseek-v4-flash`) |
| `aiapi_network` | `AIAPI_NETWORK_API_KEY`, `AIAPI_NETWORK_MODEL` (default `deepseek-v4.1-flash`) |
| `voight` | `VOIGHT_API_KEY`, `VOIGHT_MODEL` (default `qwen/qwen4-35b-a3b`) |
| `infron` | `INFRON_API_KEY`, `INFRON_MODEL` (default `deepseek/deepseek-v4-flash`) |
| `lmstudio` (local) | `LM_STUDIO_BASE_URL`, `LM_STUDIO_MODEL`, optional `LM_STUDIO_API_KEY` |

Infron's [model list](https://llm.onerouter.pro/v1/models) is public. The provider card checks the HTTP status of an authenticated [balance lookup](https://infron.ai/docs/billing-apis/credits/get-remaining-credits) at `https://api.onerouter.pro/v1/balance`. A valid key does not guarantee credit or access to a specific model. Choose a chat model that supports tool calls and keep the full `vendor/model` ID.

The agent researches and analyses whether a stock is worth buying and cites its sources. It does not place or confirm orders. See [AI Agent](AI-Agent).
