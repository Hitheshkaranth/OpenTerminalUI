import type { CountryCode, MarketCode } from "./markets";

export type ChartPoint = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  s?: string;   // session: "pre", "rth", "post", etc.
  ext?: boolean; // isExtended
};

export type ChartResponse = {
  ticker: string;
  interval: string;
  currency: string;
  data: ChartPoint[];
  meta?: {
    warnings?: Array<{ code: string; message: string }>;
    pagination?: {
      cursor?: number | null;
      has_more?: boolean;
      limit?: number | null;
      requested_cursor?: number | null;
      returned?: number;
      total?: number;
    };
  };
};

export type IndicatorPoint = {
  t: number;
  values: Record<string, number | null>;
};

export type IndicatorResponse = {
  ticker: string;
  indicator: string;
  params: Record<string, number | string>;
  data: IndicatorPoint[];
  meta?: {
    warnings?: Array<{ code: string; message: string }>;
  };
};

export type Provenance = {
  source: string;
  quality: "live" | "delayed" | "cached" | "synthetic" | "unavailable";
  as_of: string | null;
  latency_ms: number | null;
  note: string | null;
};

export type StockSnapshot = {
  ticker: string;
  symbol: string;
  company_name?: string;
  logo_url?: string;
  website?: string;
  sector?: string;
  industry?: string;
  current_price?: number;
  currency?: string;
  change_pct?: number;
  market_cap?: number;
  pe?: number;
  forward_pe_calc?: number;
  pb_calc?: number;
  ps_calc?: number;
  ev_ebitda?: number;
  roe_pct?: number;
  roa_pct?: number;
  op_margin_pct?: number;
  net_margin_pct?: number;
  rev_growth_pct?: number;
  eps_growth_pct?: number;
  div_yield_pct?: number;
  beta?: number;
  country_code?: string;
  exchange?: string;
  classification?: {
    exchange?: string;
    country_code?: string;
    flag_emoji?: string;
    currency?: string;
    has_futures?: boolean;
    has_options?: boolean;
  };
  indices?: string[];
  fifty_two_week_low?: number;
  fifty_two_week_high?: number;
  raw?: Record<string, unknown>;
  provenance?: Provenance;
};

export type FinancialSection = Array<Record<string, string | number | null>>;

export type FinancialsResponse = {
  ticker: string;
  period: "annual" | "quarterly";
  income_statement: FinancialSection;
  balance_sheet: FinancialSection;
  cashflow: FinancialSection;
};

export type ScreenerRule = {
  field: string;
  op: ">" | "<" | ">=" | "<=" | "==" | "!=";
  value: number;
};

export type ScreenerResponse = {
  count: number;
  rows: Array<Record<string, string | number | null>>;
  meta?: {
    warnings?: Array<{ code: string; message: string }>;
  };
};

export type ScreenerFactorConfig = {
  field: string;
  weight: number;
  higher_is_better: boolean;
};

export type ScreenerV2Meta = {
  warnings?: Array<{ code: string; message: string }>;
  factors?: ScreenerFactorConfig[];
  sector_neutral?: boolean;
  heatmap?: Array<{ id: string; data: Array<{ x: string; y: number }> }>;
};

export type ScreenerV2Response = {
  count: number;
  rows: Array<Record<string, string | number | null>>;
  meta?: ScreenerV2Meta;
};

export type ScannerDetectorRule = {
  type: string;
  params: Record<string, unknown>;
};

export type ScannerPreset = {
  id: string;
  name: string;
  universe: string;
  timeframe: string;
  liquidity_gate: {
    min_price: number;
    min_avg_volume: number;
    min_avg_traded_value: number;
  };
  rules: ScannerDetectorRule[];
  ranking: {
    mode: string;
    params: Record<string, unknown>;
  };
  created_at: string;
  updated_at: string;
};

export type ScannerPresetPayload = Omit<ScannerPreset, "id" | "created_at" | "updated_at">;

export type ScannerRun = {
  id: string;
  preset_id?: string | null;
  started_at: string;
  finished_at?: string | null;
  status: string;
  summary: Record<string, unknown>;
};

export type ScannerResult = {
  run_id: string;
  symbol: string;
  setup_type: string;
  score: number;
  signal_ts?: string | null;
  levels: Record<string, unknown>;
  features: Record<string, unknown>;
  explain: {
    steps?: Array<{ rule: string; passed: boolean; value: unknown; expected: string }>;
    event_type?: string;
  };
};

export type PeerMetric = {
  metric: string;
  target_value: number;
  peer_median: number | null;
  peer_mean: number | null;
  target_percentile: number | null;
};

export type PeerResponse = {
  ticker: string;
  universe: string;
  metrics: PeerMetric[];
};

export type RelativeValuationResponse = {
  unavailable_reason?: string | null;
  ticker: string;
  current_price: number | null;
  methods: Record<string, number | null>;
  blended_fair_value: number | null;
  upside_pct: number | null;
};

export type DcfAssumptions = {
  base_fcf: number | null;
  growth_rate: number | null;
  discount_rate: number | null;
  terminal_growth: number | null;
  net_debt: number | null;
  years: number | null;
};

/** Rates in `assumptions` are fractions (0.12 = 12%). */
export type DcfResponse = {
  enterprise_value: number | null;
  equity_value: number | null;
  per_share_value: number | null;
  terminal_value: number | null;
  projection: Array<Record<string, number>>;
  currency: string | null;
  unavailable_reason: string | null;
  assumptions: DcfAssumptions | null;
};

export type FundamentalScoresResponse = {
  ticker: string;
  currency: string | null;
  fiscal_end: string | null;
  source: string | null;
  /** Bank or insurer: several measures do not apply. */
  financial: boolean;
  /** Checks passed, out of `piotroski_evaluated` (not out of `piotroski_total`). */
  piotroski_f_score: number | null;
  piotroski_evaluated: number;
  piotroski_total: number;
  altman_z_score: number | null;
  graham_number: number | null;
  peg_ratio: number | null;
  /** Earnings yield + ROIC as a fraction; despite the name it is not a rank. */
  magic_formula_rank: number | null;
  /** Fractions. */
  dupont_analysis: {
    profit_margin: number | null;
    asset_turnover: number | null;
    equity_multiplier: number | null;
    roe: number | null;
  };
  cash_conversion_cycle: number | null;
  /** Percent points. */
  fcf_yield_pct: number | null;
  cagr: {
    revenue_3y_pct: number | null;
    profit_3y_pct: number | null;
  };
  inputs: {
    pe: number | null;
    earnings_growth_pct: number | null;
    earnings_yield: number | null;
    roic: number | null;
  };
  /** Field name -> plain-English inputs that were not available. */
  missing: Record<string, string[]>;
};

export type PortfolioItem = {
  id: number;
  ticker: string;
  quantity: number;
  avg_buy_price: number;
  buy_date: string;
  sector?: string | null;
  current_price: number | null;
  current_value: number | null;
  pnl: number | null;
  exchange?: string | null;
  country_code?: string | null;
  flag_emoji?: string | null;
  has_futures?: boolean;
  has_options?: boolean;
  /** ISO currency the holding is priced in (e.g. "USD", "INR"); null when unknown. */
  currency?: string | null;
};

export type PortfolioCurrencyTotals = {
  total_cost: number;
  total_value: number | null;
  overall_pnl: number | null;
};

export type PortfolioResponse = {
  items: PortfolioItem[];
  summary: {
    /** null when the book mixes currencies — see totals_by_currency. */
    total_cost: number | null;
    total_value: number | null;
    overall_pnl: number | null;
    /** The single currency of the book, or null when mixed/unknown. */
    currency?: string | null;
    mixed_currency?: boolean;
    totals_by_currency?: Record<string, PortfolioCurrencyTotals>;
  };
};

export type SectorAllocationResponse = {
  total_value: number;
  sectors: Array<{ sector: string; value: number; weight_pct: number }>;
  industries: Array<{ industry: string; value: number; weight_pct: number }>;
};

export type PortfolioRiskMetrics = {
  sharpe_ratio: number;
  sortino_ratio: number;
  max_drawdown: number;
  beta: number;
  alpha: number;
  information_ratio: number;
};

export type PortfolioCorrelationResponse = {
  symbols: string[];
  matrix: Array<Array<{ x: string; y: string; value: number }>>;
  rolling: Array<{ date: string; pair: string; value: number }>;
};

export type CorrelationMatrixResponse = {
  symbols: string[];
  matrix: number[][];
  period_start: string;
  period_end: string;
};

export type CorrelationRollingPoint = {
  date: string;
  correlation: number;
};

export type CorrelationRegime = {
  start: string;
  end: string;
  avg_correlation: number;
  label: "high" | "medium" | "low";
};

export type CorrelationRollingResponse = {
  series: CorrelationRollingPoint[];
  current: number;
  avg: number;
  min: number;
  max: number;
  regimes: CorrelationRegime[];
};

export type CorrelationCluster = {
  cluster_id: number;
  symbols: string[];
  avg_intra_correlation: number;
};

export type CorrelationDendrogramNode = {
  name?: string;
  distance: number;
  children: CorrelationDendrogramNode[];
};

export type CorrelationClustersResponse = {
  clusters: CorrelationCluster[];
  dendrogram: CorrelationDendrogramNode;
};

export type PortfolioDividendTracker = {
  upcoming: Array<{
    symbol: string;
    event_date: string;
    ex_date?: string | null;
    payment_date?: string | null;
    dividend_per_share: number | null;
    position_qty: number;
    projected_income: number | null;
    title: string;
  }>;
  annual_income_projection: number;
};

export type PortfolioBenchmarkOverlay = {
  benchmark: string;
  equity_curve: Array<{ date: string; portfolio: number; benchmark: number }>;
  alpha: number;
  tracking_error: number;
};

export type TaxLotRow = {
  id: number;
  ticker: string;
  quantity: number;
  remaining_quantity: number;
  buy_price: number;
  buy_date: string;
  current_price?: number | null;
  unrealized_gain?: number | null;
};

export type TaxLotSummary = {
  lots: TaxLotRow[];
  unrealized_gain_total: number;
};

export type TaxLotRealizationResponse = {
  symbol: string;
  method: string;
  sell_quantity: number;
  sell_price: number;
  sell_date: string;
  realizations: Array<{
    lot_id: number;
    ticker: string;
    quantity: number;
    buy_price: number;
    sell_price: number;
    buy_date: string;
    sell_date: string;
    holding_days: number;
    holding_period: "short_term" | "long_term";
    realized_gain: number;
  }>;
  realized_gain_total: number;
  short_term_gain: number;
  long_term_gain: number;
};

export type PluginManifestItem = {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  entry_point: string;
  required_permissions: string[];
  enabled: boolean;
};

export type ScheduledReport = {
  id: string;
  report_type: string;
  frequency: string;
  email: string;
  data_type: string;
  enabled: boolean;
};

export type Watchlist = {
  id: string;
  name: string;
  symbols: string[];
  column_config: Record<string, Record<string, unknown>>;
  created_at: string;
};

export type WatchlistItem = {
  id: string;
  watchlist_name?: string;
  ticker: string;
  exchange?: string | null;
  country_code?: string | null;
  flag_emoji?: string | null;
  has_futures?: boolean;
  has_options?: boolean;
};

export type AlertRule = {
  id: string;
  symbol?: string;
  condition_type?: string;
  parameters?: Record<string, unknown>;
  status?: string;
  triggered_at?: string | null;
  cooldown_seconds?: number;
  conditions?: AlertCondition[];
  logic?: "AND" | "OR" | string;
  delivery_channels?: string[];
  delivery_config?: Record<string, unknown>;
  cooldown_minutes?: number;
  last_triggered_at?: string | null;
  expiry_date?: string | null;
  max_triggers?: number;
  trigger_count?: number;
  channels?: string[];
  channel_status?: Record<string, { enabled: boolean; configured: boolean }>;
  ticker: string;
  alert_type: string;
  condition: string;
  threshold: number | null | undefined;
  note: string;
  created_at: string;
};

export type AlertCondition = {
  field: string;
  operator: string;
  value: number | string | null;
  params?: Record<string, unknown>;
};

export type AlertDeliveryChannel = "in_app" | "webhook" | "telegram" | "discord";

export type AlertDeliveryOptions = {
  channels: Record<
    string,
    {
      label: string;
      required_config: string[];
      available: boolean;
    }
  >;
};

export type AlertTriggerEvent = {
  id: string;
  alert_id: string;
  symbol: string;
  condition_type: string;
  triggered_value?: number | null;
  triggered_at: string;
  source?: string;
  context?: Record<string, unknown>;
  event_type?: string;
  payload?: Record<string, unknown>;
};

export type PaperPortfolio = {
  id: string;
  name: string;
  initial_capital: number;
  current_cash: number;
  base_currency?: string;
  is_active?: boolean;
  created_at?: string;
};

export type PaperOrder = {
  id: string;
  symbol: string;
  side: string;
  order_type: string;
  quantity: number;
  limit_price?: number | null;
  sl_price?: number | null;
  status: string;
  fill_price?: number | null;
  fill_time?: string | null;
  slippage_bps?: number;
  commission?: number;
  risk_rejection?: string | null;
  base_currency?: string;
};

export type PaperOrderResult = Pick<PaperOrder, "id" | "symbol" | "status" | "fill_price" | "fill_time" | "risk_rejection" | "base_currency">;

export type PaperTrade = {
  id: string;
  order_id: string;
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  timestamp: string;
  pnl_realized?: number | null;
};

export type PaperPosition = {
  id: string;
  symbol: string;
  quantity: number;
  avg_entry_price: number;
  mark_price: number;
  unrealized_pnl: number;
};

export type PaperPerformance = {
  portfolio_id: string;
  equity: number;
  pnl: number;
  cumulative_return: number;
  daily_pnl_curve: Array<{ t: string; equity: number }>;
  sharpe_ratio: number;
  max_drawdown: number;
  win_rate: number;
  avg_win_loss_ratio: number;
  profit_factor: number;
  trade_count: number;
};

export type YieldCurveDataPoint = {
  label: string;
  series_id: string;
  order: number;
  yield: number;
  date: string;
  chg_1d?: number | null;
  chg_1w?: number | null;
  chg_1m?: number | null;
  chg_1y?: number | null;
};

export type YieldCurveResponse = {
  date: string | null;
  data: YieldCurveDataPoint[];
  spreads?: Record<string, number>;
  mock?: boolean;
  source?: string;
  partial?: boolean;
};

export type SpreadHistoryResponse = {
  history: Array<{ date: string; value: number }>;
  mock?: boolean;
};

export type EconomicEvent = {
  date: string;
  time: string;
  country: string;
  event_name: string;
  impact: 'high' | 'medium' | 'low' | 'unknown';
  announcement_datetime_utc?: string;
  timezone?: string;
  source_url?: string;
  release_time_assumed?: boolean;
  actual?: number | string | null;
  forecast?: number | string | null;
  previous?: number | string | null;
  unit?: string;
  currency?: string;
};

export type MacroIndicator = {
  value: number;
  last_value: number | null;
  date: string;
  label?: string;
  unit?: string;
  source_url?: string;
  history: Array<{ date: string; value: number }>;
};

export type MacroRegion = Record<string, MacroIndicator>;

export type MacroIndicatorsResponse = Record<string, MacroRegion>;

export type AIQueryResult = {
  type: 'screener_results' | 'data_table' | 'chart_command' | 'text_answer';
  data: Record<string, unknown>;
  explanation: string;
};

export type PriceRange = {
  low?: number | null;
  high?: number | null;
};

export type DataVersion = {
  id: string;
  name: string;
  description: string;
  source: string;
  is_active: boolean;
  created_at: string;
  metadata?: Record<string, unknown>;
};

export type PriceSeriesResponse = {
  symbol: string;
  adjusted: boolean;
  data_version_id: string;
  count: number;
  items: Array<{
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
};

export type PitFundamentalsResponse = {
  symbol: string;
  as_of: string;
  data_version_id: string;
  metrics: Record<string, number>;
};

export type UniverseMembersResponse = {
  universe_id: string;
  as_of?: string | null;
  data_version_id: string;
  count: number;
  members: Array<{ symbol: string; start_date: string; end_date?: string | null }>;
};

export type RiskPortfolioResponse = {
  symbols: string[];
  portfolio_value: number;
  confidence: number;
  parametric: Record<string, number>;
  historical: Record<string, number>;
  rolling_covariance: Array<{ date: string; matrix: number[][]; symbols: string[] }>;
  factor_exposures: Record<string, number>;
  scenarios: Array<{ id: string; name: string; pnl: number; post_value: number }>;
};

export type OmsOrder = {
  id: string;
  symbol: string;
  side: string;
  quantity: number;
  order_type: string;
  limit_price?: number | null;
  status: string;
  rejection_reason?: string | null;
  created_at: string;
};

export type AuditEvent = {
  id: string;
  user_id?: string | null;
  username?: string;
  event_type: string;
  entity_type: string;
  entity_id?: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  ip_address?: string;
};

export type KillSwitch = {
  id: string;
  scope: string;
  enabled: boolean;
  reason: string;
  updated_at: string;
};

export type EquityPerformanceSnapshot = {
  symbol: string;
  period_changes_pct: {
    "1D"?: number | null;
    "1W"?: number | null;
    "1M"?: number | null;
    "3M"?: number | null;
    "6M"?: number | null;
    "1Y"?: number | null;
  };
  max_up_move_pct?: number | null;
  max_down_move_pct?: number | null;
  day_range: PriceRange;
  range_52w: PriceRange;
};

export type PromoterHoldingPoint = {
  date: string;
  promoter: number;
  fii: number;
  dii: number;
  public: number;
};

export type PromoterHoldingsResponse = {
  symbol: string;
  history: PromoterHoldingPoint[];
  warning?: string | null;
};

export type ShareholdingCategory = {
  category: string;
  percentage: number;
  shares?: number | null;
  quarter: string;
};

export type ShareholdingTrendPoint = {
  quarter: string;
  promoter: number;
  fii: number;
  dii: number;
  public: number;
  government?: number;
};

export type InstitutionalHolder = {
  holder: string;
  shares: number;
  change: number;
  date_reported?: string;
};

export type ShareholdingPatternResponse = {
  symbol: string;
  total_shares: number;
  promoter_holding: number;
  fii_holding: number;
  dii_holding: number;
  public_holding: number;
  government_holding: number;
  categories: ShareholdingCategory[];
  quarter: string;
  as_of_date: string;
  historical: ShareholdingTrendPoint[];
  source?: "nse" | "fmp" | string;
  institutional_holders?: InstitutionalHolder[];
  warning?: string | null;
};

export type DeliverySeriesPoint = {
  date: string;
  close: number;
  volume: number;
  delivery_pct: number;
};

export type DeliverySeriesResponse = {
  symbol: string;
  interval: string;
  points: DeliverySeriesPoint[];
};

export type CapexPoint = {
  date: string;
  capex: number;
  source: "reported" | "estimated" | string;
};

export type CapexTrackerResponse = {
  symbol: string;
  points: CapexPoint[];
};

export type TopBarTicker = {
  key: string;
  label: string;
  symbol: string;
  price?: number | null;
  change_pct?: number | null;
};

export type TopBarTickersResponse = {
  items: TopBarTicker[];
};

export type PythonExecuteResponse = {
  stdout: string;
  stderr: string;
  result: unknown;
  timed_out: boolean;
};

export type BulkDeal = {
  symbol: string;
  clientName: string;
  buySell: "BUY" | "SELL";
  quantity: number | string;
  tradePrice: number | string;
  remarks?: string;
};

export type MarketEvent = {
  date: string;
  ticker: string;
  event: string;
};

export type MarketStatus = {
  market: string;
  marketStatus: string;
  tradeDate: string;
  index: string;
  last: number;
  variation: number;
  percentChange: number;
};

export type MutualFund = {
  scheme_code: number;
  scheme_name: string;
  isin_growth?: string | null;
  isin_div_payout?: string | null;
  nav: number;
  nav_date: string;
  fund_house: string;
  scheme_type: string;
  scheme_category: string;
  scheme_sub_category: string;
  returns_1y?: number | null;
};

export type MutualFundNavPoint = {
  date: string;
  nav: number;
};

export type MutualFundNavHistoryResponse = {
  scheme_code: number;
  scheme_name: string;
  nav_history: MutualFundNavPoint[];
};

export type MutualFundPerformance = {
  scheme_code: number;
  scheme_name: string;
  fund_house: string;
  category: string;
  current_nav: number;
  returns_1m?: number | null;
  returns_3m?: number | null;
  returns_6m?: number | null;
  returns_1y?: number | null;
  returns_3y?: number | null;
  returns_5y?: number | null;
  returns_since_inception?: number | null;
  expense_ratio?: number | null;
  aum_cr?: number | null;
  risk_rating?: string | null;
};

export type MutualFundDetailsResponse = {
  fund: MutualFund | null;
  nav_history: MutualFundNavHistoryResponse;
  performance: MutualFundPerformance;
};

export type MutualFundRanking = {
  scheme_code: number;
  scheme_name: string;
  category: string;
  returns_1y: number;
  returns_3y: number;
  returns_5y: number;
  rank: number;
};

export type RollingReturnPoint = {
  date: string;
  return_pct: number;
};

export type RollingReturnsResponse = {
  scheme_code: number;
  window_years: number;
  returns: RollingReturnPoint[];
};

export type SipCalcResponse = {
  monthly_amount: number;
  years: number;
  expected_return: number;
  total_investment: number;
  estimated_returns: number;
  total_value: number;
};

export type FundOverlapItem = {
  scheme_name: string;
  overlap_pct: number;
  common_stocks: string[];
};

export type FundOverlapResponse = {
  funds: string[];
  overlap_matrix: Record<string, Record<string, number>>;
  common_holdings: Record<string, string[]>;
};

export type BondScreenerItem = {
  isin: string;
  issuer_name: string;
  rating: string;
  coupon_rate: number;
  maturity_date: string;
  ltp: number;
  yield: number;
  issuer_type: string;
};

export type CreditSpreadPoint = {
  date: string;
  ig_spread: number;
  hy_spread: number;
};

export type RatingsMigrationItem = {
  date: string;
  issuer_name: string;
  old_rating: string;
  new_rating: string;
  direction: "upgrade" | "downgrade";
};

export type MutualFundCompareResponse = {
  period: string;
  funds: MutualFundPerformance[];
  normalized: Record<string, Array<{ date: string; value: number }>>;
};

export type PortfolioMutualFund = {
  id: string;
  scheme_code: number;
  scheme_name: string;
  fund_house: string;
  category: string;
  units: number;
  avg_nav: number;
  current_nav: number;
  invested_amount: number;
  current_value: number;
  pnl: number;
  pnl_pct: number;
  xirr?: number | null;
  sip_transactions: Array<Record<string, unknown>>;
  added_at: string;
};

export type PortfolioMutualFundsResponse = {
  items: PortfolioMutualFund[];
  summary: {
    total_invested: number;
    total_current_value: number;
    total_pnl: number;
    total_pnl_pct: number;
  };
};

export type CorporateEventType =
  | "dividend"
  | "bonus"
  | "split"
  | "rights"
  | "agm"
  | "egm"
  | "board_meeting"
  | "buyback"
  | "delisting"
  | "ipo"
  | "merger"
  | "earnings"
  | "insider_trade"
  | "block_deal"
  | "bulk_deal"
  | "credit_rating";

export type CorporateEvent = {
  symbol: string;
  event_type: CorporateEventType;
  title: string;
  description: string;
  event_date: string;
  ex_date?: string | null;
  record_date?: string | null;
  payment_date?: string | null;
  value?: string | null;
  source: string;
  impact: "positive" | "negative" | "neutral" | string;
  url?: string | null;
};

export type InsiderTrade = {
  date: string;
  symbol: string;
  name: string;
  insider_name: string;
  designation?: string | null;
  type: "buy" | "sell" | string;
  quantity: number;
  price?: number | null;
  value?: number | null;
  post_holding_pct?: number | null;
  currency?: string | null;
  source?: string | null;
};

export type InsiderStockSummary = {
  total_buys: number;
  total_sells: number;
  net_value: number;
  insider_count: number;
};

export type InsiderStockResponse = {
  trades: InsiderTrade[];
  summary: InsiderStockSummary;
};

export type InsiderTopActivityRow = {
  symbol: string;
  name: string;
  currency?: string | null;
  total_value: number;
  trade_count: number;
  avg_price: number;
  latest_date?: string | null;
};

export type InsiderClusterRow = {
  symbol: string;
  name: string;
  currency?: string | null;
  insider_count: number;
  total_value: number;
  insiders: Array<{
    name: string;
    designation?: string | null;
    value: number;
    date?: string | null;
  }>;
};

export type EarningsDate = {
  symbol: string;
  company_name: string;
  earnings_date: string;
  fiscal_quarter: string;
  fiscal_year: number;
  quarter: number;
  estimated_eps?: number | null;
  actual_eps?: number | null;
  eps_surprise?: number | null;
  eps_surprise_pct?: number | null;
  estimated_revenue?: number | null;
  actual_revenue?: number | null;
  revenue_surprise?: number | null;
  revenue_surprise_pct?: number | null;
  time: string;
  source: string;
};

export type QuarterlyFinancial = {
  symbol: string;
  quarter: string;
  quarter_end_date: string;
  revenue: number;
  revenue_qoq_pct?: number | null;
  revenue_yoy_pct?: number | null;
  net_profit: number;
  net_profit_qoq_pct?: number | null;
  net_profit_yoy_pct?: number | null;
  operating_profit?: number | null;
  operating_margin_pct?: number | null;
  net_margin_pct?: number | null;
  ebitda?: number | null;
  eps?: number | null;
  eps_qoq_pct?: number | null;
  eps_yoy_pct?: number | null;
};

export type EarningsAnalysis = {
  symbol: string;
  company_name: string;
  next_earnings_date?: EarningsDate | null;
  last_earnings?: EarningsDate | null;
  quarterly_financials: QuarterlyFinancial[];
  revenue_trend: string;
  profit_trend: string;
  consecutive_beats: number;
  avg_eps_surprise_pct: number;
};

export type ScreenerPresetV3 = {
  id: string;
  name: string;
  category: string;
  description: string;
  query: string;
  default_sort?: string;
  columns: string[];
  model_scores: string[];
  viz_config: Record<string, unknown>;
};

export type ScreenerRunRequestV3 = {
  query?: string;
  preset_id?: string;
  universe: string;
  sort_by?: string;
  sort_order?: "asc" | "desc";
  limit: number;
  offset: number;
  columns?: string[];
  include_sparklines?: boolean;
  include_scores?: string[];
};

export type ScreenerRunResponseV3 = {
  total_results: number;
  query_parsed: string;
  execution_time_ms: number;
  results: Array<Record<string, unknown>>;
  viz_data: Record<string, unknown>;
};

export type CustomFormulaRunRequest = {
  formula: string;
  universe: "nifty50" | "nifty100" | "nifty200" | "nifty500" | "all";
  sort: "asc" | "desc";
  limit: number;
  filter_expr?: string;
};

export type CustomFormulaResult = Record<string, unknown> & {
  symbol: string;
  name?: string;
  sector?: string;
  computed_value: number;
  pe?: number | null;
  pb?: number | null;
  roe?: number | null;
  market_cap?: number | null;
};

export type CustomFormulaResponse = {
  results: CustomFormulaResult[];
  formula: string;
  count: number;
  meta?: {
    warnings?: Array<{ code: string; message: string }>;
  };
};

export type SavedFormula = {
  id: number;
  name: string;
  formula: string;
  description: string;
  created_at?: string | null;
};

export type AccountRiskProfile = "conservative" | "moderate" | "aggressive";

export type AccountTradingStyle = "discretionary" | "systematic" | "hybrid";

export type AccountNotificationMode = "quiet" | "balanced" | "priority";

export type AccountSecurityTier = "standard" | "elevated" | "restricted";

export type AccountProfile = {
  firstName: string;
  lastName: string;
  displayName: string;
  dateOfBirth: string;
  phone: string;
  timezone: string;
  location: string;
  deskFocus: string;
  riskProfile: AccountRiskProfile;
  tradingStyle: AccountTradingStyle;
  notificationMode: AccountNotificationMode;
  securityTier: AccountSecurityTier;
  bio: string;
  avatarDataUrl: string;
};

export type AccountConnectionSettings = {
  brokerName: string;
  accountAlias: string;
  preferredCountry: CountryCode;
  preferredExchange: MarketCode;
  defaultCurrency: "INR" | "USD";
};

export type AccountAggregatorSettings = {
  marketDataApiKey: string;
  executionApiKey: string;
  newsApiKey: string;
  webhookUrl: string;
};

export type AccountShortcutTone = "accent" | "info" | "success" | "warn";

export type AccountShortcutCard = {
  id: string;
  label: string;
  detail: string;
  keycap: string;
  to: string;
  tone: AccountShortcutTone;
};

export type AccountSessionActivityTone = "success" | "info" | "warn" | "danger";

export type AccountSessionActivityItem = {
  id: string;
  label: string;
  value: string;
  detail: string;
  tone: AccountSessionActivityTone;
};

export type AccountExportBundle = {
  exportedAt: string;
  user: {
    email: string;
    role: string;
  };
  profile: AccountProfile;
  connected: AccountConnectionSettings;
  aggregators: AccountAggregatorSettings;
};

export type UserScreenV3 = {
  id: string;
  user_id: string;
  name: string;
  description: string;
  query: string;
  columns_config: string[];
  viz_config: Record<string, unknown>;
  is_public: boolean;
  upvotes: number;
  created_at?: string | null;
  updated_at?: string | null;
};

export type JournalEntry = {
  id: number;
  user_id: string;
  symbol: string;
  direction: "LONG" | "SHORT";
  entry_date: string;
  entry_price: number;
  exit_date: string | null;
  exit_price: number | null;
  quantity: number;
  pnl: number | null;
  pnl_pct: number | null;
  fees: number;
  strategy: string | null;
  setup: string | null;
  emotion: string | null;
  notes: string | null;
  tags: string[];
  rating: number | null;
  created_at: string | null;
  updated_at: string | null;
};

export type JournalStatsGroup = {
  count: number;
  win_rate: number;
};

export type JournalStrategyStats = JournalStatsGroup & {
  strategy: string;
  avg_pnl: number;
};

export type JournalEmotionStats = JournalStatsGroup & {
  emotion: string;
};

export type JournalDayStats = {
  day: string;
  count: number;
  avg_pnl: number;
};

export type JournalStats = {
  total_trades: number;
  open_trades: number;
  closed_trades: number;
  win_rate: number;
  avg_win_pct: number;
  avg_loss_pct: number;
  profit_factor: number | null;
  largest_win: number;
  largest_loss: number;
  expectancy: number;
  current_streak: number;
  best_streak: number;
  worst_streak: number;
  total_pnl: number;
  avg_pnl: number;
  by_strategy: JournalStrategyStats[];
  by_day_of_week: JournalDayStats[];
  by_emotion: JournalEmotionStats[];
};

export type JournalEquityPoint = {
  date: string;
  cumulative_pnl: number;
};

export type JournalCalendarDay = {
  date: string;
  pnl: number;
  trade_count: number;
};

export * from "./markets";
export * from "./financialReports";
