# Fundamental underwriting: research, feature set and implementation design

Date: 2026-12-30. Status: phases 0-3 built; phase 4 (F8) not started. FCFF timing differs from section 5: reinvestment for year t is charged at the end of year t-1, so growth at RONIC = WACC adds exactly nothing.

## 1. How professional investors work, and what it implies here

| Approach | What they actually do | Source status | Feature it implies |
|---|---|---|---|
| Research house (Morningstar) | Moat = ROIC above cost of capital for 10+/20+ years. 3-stage DCF: explicit 5-10y, fade of return on new capital (1y no-moat, 10-15y+ wide), then value-neutral perpetuity. Bull and bear set at the 25% tails. Wider uncertainty demands a bigger discount. Banks use equity cash flow | Primary PDF read | Fade DCF, scenario range, margin of safety, bank model |
| Quality compounder (Fundsmith) | High return on operating capital, in cash, unlevered; reinvestment at high returns; no reliance on leverage; do not overpay | Primary manual read (Stewardship Fund edition) | ROIC, incremental ROIC, cash conversion, unlevered view |
| Owner (Berkshire 1986) | Earnings + non-cash charges - capex needed to hold position and volume; "( c) must be a guess" | Primary letter read | Owner earnings as a **range**, never one number |
| Sell side (Morgan Stanley) | Bear/base/bull on every stock since 2007; skew matters | Abstracts and firm pages only | Risk-reward bar |
| Hedge fund | Thesis, consensus, variant view, catalysts, expected return, risks | Practitioner guides only | Variant view and kill criteria in the dossier |
| Expectations investing (Mauboussin/Rappaport) | Read what the price implies, then ask if it is achievable | Summaries only (paper returned 403) | Existing reverse DCF, compared with base case |
| Value (Greenwald) | Asset value, then no-growth earnings power, then growth only if returns beat cost of capital | Summaries and lecture notes | Value stack: no-growth value vs price paid for growth |

Not found, so not relied on: Capital Group process, Baillie Gifford's question framework, private-equity quality-of-earnings practice.

## 2. What the papers support

| Paper | Finding | How we use it |
|---|---|---|
| Asness, Frazzini, Pedersen, *Quality Minus Junk* (full text read) | Quality = z(profitability + growth + safety), from ranked z-scores. Profitability: GPOA, ROE, ROA, CFOA, gross margin, low accruals. Safety: beta, leverage, O-score, Z-score, ROE volatility. US QMJ factor alphas 39-60 bp/month | Template for the cross-sectional score (phase 4). Payout is not in the main definition |
| Novy-Marx 2013 (abstract) | Gross profit/assets predicts returns about as well as book-to-market | Headline quality metric |
| Piotroski 2000 (secondary) | Nine signals, tested **inside the cheapest book-to-market quintile**. A 1997-2019 replication found low scorers did not reliably underperform | Show the nine checks; do not present as a universal rating |
| Sloan 1996 (secondary) | Accrual earnings persist less than cash earnings; 10.4% average hedge return 1962-91. Later work finds the return faded | Use as an earnings-quality flag, not a return forecast |
| Beneish M-score | 8 ratios; above -1.78 is a flag; financials excluded | Forensic flag; needs all 8 inputs or shows "not computable" |
| Cooper, Gulen, Schill 2008; Pontiff, Woodgate 2008 (abstracts) | High asset growth and share issuance precede weaker returns (the first is contested) | Capital-allocation flags |
| Joos, Piotroski, Srinivasan 2016 (abstract) | Bull-bear spread predicts the size of later valuation errors | Spread sets the uncertainty label |
| Cohen, Malloy, Nguyen 2020 (abstract) | Firms that change 10-K language underperform non-changers, especially risk factors, litigation, executives | Filing-diff feature on `filings_rag` (phase 4) |
| McLean, Pontiff 2016 (abstract) | Tests decay of 97 published predictors | UI copy never promises returns |

Conclusion: use the papers as **diagnostics that direct attention**, and valuation scenarios as the decision tool. Do not ship a single buy score.

## 3. What the repo has today

Already good, reuse: reverse DCF, dossiers with thesis conditions, filings RAG, guidance tracker, peer KPIs, insider/ownership, point-in-time table, provenance chip, agent tool registry.

### Defects found on live data, 2026-12-30

| # | Defect | Evidence | Location |
|---|---|---|---|
| D1 | Yahoo now returns no `TotalRevenue`, `Ebitda`, EPS or average shares (6 of 6 symbols). `OperatingRevenue` does work | Revenue history empty; margin, turnover and DuPont ROE all show 0 | `backend/core/yahoo_client.py:20` |
| D2 | Auto-DCF reads only `fmp_income`, which is empty whenever Yahoo answers, then falls back to 3% of market cap | EV / market cap = 0.49855 for AAPL, MSFT **and** JPM: "fair value" is always half the price | `backend/api/routes/valuation.py:14` |
| D3 | Missing data becomes 0, then gets scored | AAPL ROIC 0.0 (about 68-72% from the same provider); Altman 0.0 for all four, which reads as distress; missing P/E gives valuation score 80 | `backend/api/routes/fundamentals.py:274` |
| D4 | `retainedEarnings` is mapped from total equity incl. minorities | Altman would be wrong even with full inputs | `_YAHOO_BALANCE_MAP` |
| D5 | Fallback FCF is `operating_cash - capex`, but Yahoo capex is negative | Adds capex instead of subtracting | same route |
| D6 | Momentum fixed at 50 inside the DVM score | Constant for every stock | same route |
| D7 | Screener Piotroski treats missing values as 0 | Checks pass or fail on absent data | `backend/screener/models/piotroski.py` |
| D8 | Reverse DCF uses 12% for every market; terminal growth is 3% in the API, 4% in the UI | Same hurdle for USD and INR companies | `backend/valuation/routes.py`, `ReverseDcfCard.tsx` |

Consumers of D2/D3 are `ScoreCard`, `ValuationPanel` and `FundamentalMetricsPanel` (Stock Detail).

### Data limits that shape the design

- Yahoo gives **4 annual periods**. That allows 3-year incremental ROIC, not a 10-year moat test or QMJ's 5-year growth.
- Extra lines confirmed for AAPL and RELIANCE: current assets/liabilities, retained earnings, receivables, payables, inventory, net PP&E, SG&A, depreciation, tax rate, interest, EBIT, long-term debt, dividends. Buybacks were missing for RELIANCE.
- Banks lack EBIT, current assets and capex. They need a separate path.
- Consensus estimates came back empty for all four symbols, so "vs consensus" is optional.
- Statement currency can differ from price currency. Compare them and refuse to value on mismatch until FX conversion exists.

### Prototype on live data (latest fiscal year)

| | ROIC (avg capital) | GP/assets | Accruals/assets | FCF/net income | Capex/depreciation |
|---|---|---|---|---|---|
| AAPL | 72% | 0.58 | -0.03 | 1.03 | 0.7x |
| MSFT | 29% | 0.30 | -0.07 | 0.50 | 3.0x |
| KO | 17% | 0.28 | +0.05 | 0.40 | 2.0x |
| RELIANCE | 7.6% | 0.12 | -0.05 | 0.86 | 2.1x |
| TCS | 50% | 0.66 | -0.02 | 0.97 | 0.7x |

The metrics separate businesses sensibly and raise useful questions (MSFT capex, KO cash conversion). One-year incremental ROIC does not work: TCS shows 58x because capital barely moved. Use 3 years and suppress it when the capital change is under 5% of opening capital.

## 4. Feature set

| ID | Feature | Question answered | Phase |
|---|---|---|---|
| F0 | Correct and honest inputs (D1-D8) | Can I trust the numbers? | 0 |
| F1 | Returns on capital: ROIC, ROIC excluding excess cash, 3y incremental ROIC, margin x turnover | Is it a good business? | 1 |
| F2 | Cash and earnings quality: conversion, accruals, owner-earnings range, Beneish, nine Piotroski checks | Are the profits real? | 1 |
| F3 | Balance sheet: net debt/EBITDA, interest cover, Altman | Can it survive a bad year? | 1 |
| F4 | Capital allocation: where 3 years of operating cash went; share count; asset growth | Does management use cash well? | 1 |
| F5 | Bear/base/bull fade DCF; residual income for banks | What is it worth? | 2 |
| F6 | Price-implied vs base case, and value stack | What must I believe? | 2 |
| F7 | Save case to dossier: variant view, kill criteria, monitoring | What would change my mind? | 3 |
| F8 | Screener fields, sector-relative quality rank, filing-language diff | Where should I look next? | 4 |

Out of scope: buy/sell ratings, automatic moat labels (4 years cannot prove a moat), order placement.

## 5. Backend design

New package `backend/underwriting/`, following the `valuation/` pattern (pure builders, thin routes):

```
statements.py   provider payload -> list[AnnualStatement], one canonical shape
metrics.py      F1-F4, pure functions
scenarios.py    F5-F6, pure functions
service.py      fetch, sector routing, provenance
routes.py       /api/underwriting/{symbol}
```

**Statements.** A frozen dataclass per fiscal year; every field `float | None`; capex stored as a positive outflow. Revenue resolves `TotalRevenue -> OperatingRevenue -> FMP revenue`, recording which was used. Merge per year; never mix sources within one ratio. `/scores` and `/dcf` move onto this loader so there is one definition of each number.

**Metric contract.** Each metric is
`{key, value|null, unit, series[], status: ok|partial|not_applicable|missing, missing[], formula, source, period}`.
A missing input gives `null` plus the missing field names, never 0. Piotroski returns `passed`, `evaluated` and `checks[]`, so 5 of 6 is not displayed as 5 of 9.

**Formulas**

| Metric | Definition |
|---|---|
| NOPAT | EBIT x (1 - tax rate), rate clamped to 0-35% |
| ROIC | NOPAT / average (equity + minority interest + debt); second version subtracts cash above 2% of revenue |
| Incremental ROIC | (NOPAT_t - NOPAT_t-3) / (IC_t - IC_t-3), suppressed when the denominator is under 5% of IC_t-3 |
| Accruals | (net income - operating cash flow) / average assets |
| Owner earnings | low = net income + D&A - total capex; high = net income + D&A - min(D&A, capex) |
| Beneish | 8-variable model; needs two complete years; hidden for financials |

**Scenario valuation (non-financial).** Inputs per case: 5-year growth, terminal-year operating margin, return on new capital (RONIC), fade years; shared cost of capital.

```
Stage 1 (5y):   FCF_t = NOPAT_t x (1 - g_t / RONIC)
Stage 2 (fade): g -> terminal growth and RONIC -> WACC, linear
Stage 3:        TV = NOPAT_(n+1) / WACC          (growth adds no value)
Equity = EV - net debt - minorities;  per share = equity / diluted shares
```

When g > RONIC, FCF is negative; that is valid and must be shown, not clamped.

**Financials.** `V = B0 + sum[(ROE_t - CoE) x B_(t-1) / (1+CoE)^t]`, with ROE fading to CoE.

**Defaults** are visible and editable. Cost of equity starts from Morningstar's four risk groups (7.5 / 9 / 11 / 13.5% for USD), plus an inflation differential for INR. Base growth starts from the 3-year revenue CAGR, capped at 15%; bear and bull widen with historical volatility. The caps and the volatility rule are our choices, not from a source. Weights default to 25/50/25, also our convention: Morningstar uses 25% to define the tails, not as an averaging rule.

**API**

| Route | Purpose |
|---|---|
| `GET /api/underwriting/{symbol}` | F1-F4 metrics, default cases, provenance |
| `POST /api/underwriting/{symbol}/value` | Recompute from edited cases; bounded inputs; 422 when WACC <= terminal growth |

Cache statements for 24h; always compute price-dependent fields from the fresh snapshot. Register in `backend/api/router.py` beside `valuation_router`.

**Dossier (F7).** Add optional `valuation_case` to `DossierCreate` and `DossierUpdate` (both use `extra="forbid"`). It lives in the existing JSON payload, so no migration. Saving freezes inputs, price, statement period and output. Kill criteria reuse `ThesisCondition`. `evaluate_conditions` currently accepts only evidence with a quote, publication date and URL or document, so add an explicit `origin: "computed"` evidence type carrying formula and period; do not fake a quote. Yahoo release dates are estimated (+120 days), so mark them as such.

**Agent.** One read-only tool, `get_underwriting`, using the `ok/err` envelope. Analysis only.

**Screener (F8).** A nightly job writes metrics to the materialized store; add `roic`, `gross_profitability`, `accruals`, `cash_conversion` and `share_change_3y` to `fields.py`. Rank z-scores within market and sector, minimum 20 names, and call it "Quality rank (QMJ-style)" because growth uses 3 years, not 5.

## 6. UI design

One new Security Hub tab, **Underwrite**, after Financials (command bar code `UW`). The full reverse DCF moves here from Financials; the compact card stays on Overview. Following PRODUCT.md, four answers show first and detail opens on demand.

```
+ Business ------+ Profits real? -+ Balance sheet -+ Value vs price -+
| ROIC 29%       | FCF/NI 0.50    | Net debt/EBITDA| 8% below base   |
| falling 3y     | 1 flag         | Cover          | inside range    |
+----------------+----------------+----------------+-----------------+
| RISK-REWARD   bear |-------- price ^ ---- base ------- bull |      |
| [editable cases: growth / margin / RONIC / fade / weight]  [Reset] |
+--------------------------------------------------------------------+
| WHAT THE PRICE IMPLIES  19.7%/y  vs base case  vs 3y history       |
+--------------------------------------------------------------------+
| > Returns on capital  > Cash quality  > Capital use  > All checks  |
+--------------------------------------------------------------------+
| [Save as dossier case]  [Compare peers]              source, date  |
```

(Values are layout examples except the 19.7% AAPL and MSFT ratio figures above.)

- Components in `frontend/src/components/underwriting/`: `UnderwritingTab`, `AnswerStrip`, `RiskRewardBar`, `ScenarioEditor`, `MetricSection`, `CashUseChart`. Reuse `TerminalPanel`, `TerminalTable`, `TerminalInput`, `TerminalBadge`, `ProvenanceChip`; Recharts for charts.
- Client in `frontend/src/api/underwriting.ts`; React Query; 400ms debounce, as in `ReverseDcfCard`.
- Each metric expands to formula, inputs and period. Missing shows a dash and the reason.
- Status uses text and icon as well as colour. The bar has a table equivalent. All strings go through `t()` with zh entries.
- `ScoreCard`, `ValuationPanel` and `FundamentalMetricsPanel` must accept `null`. Remove the DVM block instead of repairing invented inputs.

## 7. Delivery order and acceptance

| Phase | Ships | Accept when |
|---|---|---|
| 0 | `statements.py`, D1-D8, null-safe Stock Detail | AAPL, MSFT and JPM no longer share an EV/market-cap ratio; no missing input renders as 0; existing tests pass |
| 1 | F1-F4, GET route, Underwrite tab | Hand-checked against filings for AAPL, KO, TCS, RELIANCE; JPM and HDFCBANK show "not applicable", not zeros |
| 2 | F5-F6, editor | Invariants below hold |
| 3 | F7, agent tool | Saved case is unchanged after a later price move; breached condition notifies once |
| 4 | F8 | Coverage % shown for each screened field |

**Tests.** Unit: each formula, each missing-input path, sign of capex, provider fallback. Valuation invariants: with RONIC = WACC, changing growth does not change value; with RONIC > WACC, more growth raises value; bear <= base <= bull for ordered inputs; feeding the implied growth back reproduces the price. Frontend: null rendering, editing, tab URL sync, zh strings. Live: opt-in script over six symbols, on one event loop (separate `TestClient` calls break the shared HTTP clients).

## 8. Decisions to confirm

1. New Underwrite tab (recommended), or fold into Financials.
2. Remove the DVM score (recommended), or rebuild it with real momentum and valuation inputs.
3. Default INR cost-of-equity premium over USD: propose +3 points, editable.

## Sources

- Morningstar methodology: https://advisor.morningstar.com/Enterprise/VTC/MasterEquityResearchMethodology_Oct2020.pdf
- Fundsmith manual: https://www.fundsmith.co.uk/media/t5vjdlkm/fsef-owners-manual.pdf
- Berkshire 1986: https://www.berkshirehathaway.com/letters/1986.html
- Quality Minus Junk: https://research-api.cbs.dk/ws/portalfiles/portal/60211462/lasse_heje_pedersen_et_al_quality_minus_junk_publishersversion.pdf
- Novy-Marx: https://www.nber.org/papers/w15940
- Piotroski: https://alphaarchitect.com/2015/05/value-investing-research-simple-methods-to-improve-the-piotroski-f-score/ ; replication https://orca.cardiff.ac.uk/id/eprint/189413/1/thesis-1616442.pdf
- Accruals decline: https://pure.psu.edu/en/publications/going-going-gone-the-apparent-demise-of-the-accruals-anomaly/
- Beneish: https://en.wikipedia.org/wiki/Beneish_M-score
- Asset growth: https://econpapers.repec.org/RePEc:bla:jfinan:v:63:y:2008:i:4:p:1609-1651 ; issuance: https://econpapers.repec.org/RePEc:bla:jfinan:v:63:y:2008:i:2:p:921-945
- Morgan Stanley framework: https://econbiz.de/Record/the-risk-reward-framework-at-morgan-stanley-research-srinivasan-suraj/10013109175 ; scenarios paper https://ink.library.smu.edu.sg/soa_research/1241
- Lazy Prices: https://www.nber.org/papers/w25084
- McLean, Pontiff: https://econpapers.repec.org/RePEc:bla:jfinan:v:71:y:2016:i:1:p:5-32
- Mauboussin series: https://www.morganstanley.com/im/en-gr/institutional-investor/insights/series/consilient-observer.html
- Greenwald: https://business.columbia.edu/insights/chazen-global-insights/greenwald-explains-value-investing-principles
- Hedge-fund pitch structure: https://streetofwalls.com/finance-training-courses/hedge-fund-training/hedge-fund-case-study/
