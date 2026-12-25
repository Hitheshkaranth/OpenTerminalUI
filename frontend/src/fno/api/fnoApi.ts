import axios from "axios";

import type {
  ChainSummary,
  GreeksChainResponse,
  IvSkewResponse,
  IvSurfaceResponse,
  OIAnalysis,
  OptionChainResponse,
  OptionsFlowItem,
  OptionsFlowSummary,
  PCRByStrikePoint,
  PCRCurrentResponse,
  PCRHistoryPoint,
  StrategyLeg,
  StrategyPayoffResponse,
} from "../types/fno";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api",
  timeout: 30000,
});

let accessTokenGetter: (() => string | null) | null = null;
export function setAccessTokenGetter(getter: (() => string | null) | null): void {
  accessTokenGetter = getter;
}

api.interceptors.request.use((config) => {
  const token = accessTokenGetter ? accessTokenGetter() : null;
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export async function fetchOptionChain(symbol: string, expiry?: string, range = 20): Promise<OptionChainResponse> {
  const { data } = await api.get<OptionChainResponse>(`/fno/chain/${encodeURIComponent(symbol.trim().toUpperCase())}`, {
    params: { expiry, range },
  });
  return data;
}

export async function fetchExpiries(symbol: string): Promise<string[]> {
  const { data } = await api.get<{ symbol: string; expiries: string[] }>(`/fno/chain/${encodeURIComponent(symbol.trim().toUpperCase())}/expiries`);
  return Array.isArray(data?.expiries) ? data.expiries : [];
}

export async function fetchChainSummary(symbol: string, expiry?: string): Promise<ChainSummary> {
  const { data } = await api.get<ChainSummary>(`/fno/chain/${encodeURIComponent(symbol.trim().toUpperCase())}/summary`, { params: { expiry } });
  return data;
}

export async function fetchGreeks(symbol: string, expiry?: string, range = 20): Promise<GreeksChainResponse> {
  const { data } = await api.get<GreeksChainResponse>(`/fno/greeks/${encodeURIComponent(symbol.trim().toUpperCase())}`, {
    params: { expiry, range },
  });
  return data;
}

export async function fetchOIAnalysis(symbol: string, expiry?: string, range = 20): Promise<OIAnalysis> {
  const { data } = await api.get<OIAnalysis>(`/fno/oi/${encodeURIComponent(symbol.trim().toUpperCase())}`, {
    params: { expiry, range },
  });
  return data;
}

export async function fetchPCR(symbol: string, expiry?: string): Promise<{ pcr_oi: number | null; pcr_vol: number | null; signal: string }> {
  const { data } = await api.get<PCRCurrentResponse>(`/fno/pcr/${encodeURIComponent(symbol.trim().toUpperCase())}`, {
    params: { expiry },
  });
  return data;
}

export async function fetchStrategyPayoff(
  legs: StrategyLeg[],
  spotRange?: [number, number],
): Promise<StrategyPayoffResponse> {
  const { data } = await api.post<StrategyPayoffResponse>("/fno/strategy/payoff", {
    legs,
    spot_range: spotRange ? [spotRange[0], spotRange[1]] : undefined,
  });
  return data;
}

export async function fetchStrategyPresets(): Promise<Record<string, unknown>> {
  const { data } = await api.get<{ presets: Record<string, unknown> }>("/fno/strategy/presets");
  return data?.presets ?? {};
}

/** A cold option-chain cache can take well over the default 30 s to build a preset. */
export const STRATEGY_PRESET_TIMEOUT_MS = 90_000;

export async function fetchStrategyFromPreset(
  payload: {
    preset: string;
    symbol: string;
    expiry?: string;
    strike_gap?: number;
  },
  options: { signal?: AbortSignal } = {},
): Promise<StrategyPayoffResponse> {
  const { data } = await api.post<StrategyPayoffResponse>("/fno/strategy/from-preset", payload, {
    signal: options.signal,
    timeout: STRATEGY_PRESET_TIMEOUT_MS,
  });
  return data;
}

export async function fetchPCRHistory(symbol: string, days = 30): Promise<PCRHistoryPoint[]> {
  const { data } = await api.get<{ symbol: string; days: number; items: PCRHistoryPoint[] }>(`/fno/pcr/${encodeURIComponent(symbol.trim().toUpperCase())}/history`, {
    params: { days },
  });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchPCRByStrike(symbol: string, expiry?: string): Promise<PCRByStrikePoint[]> {
  const { data } = await api.get<{ symbol: string; expiry?: string; items: PCRByStrikePoint[] }>(`/fno/pcr/${encodeURIComponent(symbol.trim().toUpperCase())}/by-strike`, {
    params: { expiry },
  });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchIV(symbol: string, expiry?: string): Promise<IvSkewResponse> {
  const { data } = await api.get<IvSkewResponse>(`/fno/iv/${encodeURIComponent(symbol.trim().toUpperCase())}`, { params: { expiry } });
  return data;
}

export async function fetchIVSurface(symbol: string): Promise<IvSurfaceResponse> {
  const { data } = await api.get<IvSurfaceResponse>(`/fno/iv/${encodeURIComponent(symbol.trim().toUpperCase())}/surface`);
  return data;
}

// `pending` = the symbol's chain was still loading when the server answered; it keeps
// warming in the background and a later poll fills it in.
type HeatmapOIItem = { symbol: string; available?: boolean; pending?: boolean; ce_oi_total: number | null; pe_oi_total: number | null; pcr_oi: number | null };
type HeatmapIVItem = { symbol: string; available?: boolean; pending?: boolean; atm_iv: number | null; iv_rank: number | null };

/** The server answers within ~18 s even on a cold cache; leave headroom over that. */
const HEATMAP_TIMEOUT_MS = 60_000;

export async function fetchHeatmapOI(): Promise<HeatmapOIItem[]> {
  const { data } = await api.get<{ items: HeatmapOIItem[] }>("/fno/heatmap/oi", { timeout: HEATMAP_TIMEOUT_MS });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchHeatmapIV(): Promise<HeatmapIVItem[]> {
  const { data } = await api.get<{ items: HeatmapIVItem[] }>("/fno/heatmap/iv", { timeout: HEATMAP_TIMEOUT_MS });
  return Array.isArray(data?.items) ? data.items : [];
}

export type ExpiryDashboardItem = {
  symbol: string;
  market?: "NSE" | "US";
  available?: boolean;
  expiry_date: string | null;
  days_to_expiry: number | null;
  atm_iv: number | null;
  pcr: { pcr_oi: number | null; pcr_volume: number | null; pcr_oi_change: number | null; signal: string };
  max_pain: number | null;
  support_resistance: { support: number[]; resistance: number[] };
};

export async function fetchExpiryDashboard(): Promise<ExpiryDashboardItem[]> {
  const { data } = await api.get<{ items: ExpiryDashboardItem[] }>("/fno/expiry/dashboard");
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchOptionsFlow(params: {
  symbol?: string;
  minPremium?: number;
  optionType?: "CE" | "PE";
  expiry?: string;
  limit?: number;
}): Promise<{ flows: OptionsFlowItem[]; count: number }> {
  const { data } = await api.get<{ flows: OptionsFlowItem[]; count: number }>("/fno/flow/unusual", {
    params: {
      symbol: params.symbol || undefined,
      min_premium: params.minPremium ?? 0,
      option_type: params.optionType || undefined,
      expiry: params.expiry || undefined,
      limit: params.limit ?? 100,
    },
  });
  return {
    flows: Array.isArray(data?.flows) ? data.flows : [],
    count: Number(data?.count || 0),
  };
}

export async function fetchOptionsFlowSummary(period: "1d" | "5d" = "1d", filters: { symbol?: string; minPremium?: number; optionType?: string; expiry?: string } = {}): Promise<OptionsFlowSummary> {
  const { data } = await api.get<OptionsFlowSummary>("/fno/flow/summary", { params: { period, symbol: filters.symbol, min_premium: filters.minPremium, option_type: filters.optionType, expiry: filters.expiry } });
  return data;
}

export async function fetchOptionsTickerFlow(symbol: string): Promise<{
  flows: OptionsFlowItem[];
  ticker_summary: { total_premium: number | null; bullish_pct: number; top_strikes: Array<{ strike: number; premium: number | null; flow_count: number }> };
}> {
  const { data } = await api.get<{
    flows: OptionsFlowItem[];
    ticker_summary: { total_premium: number | null; bullish_pct: number; top_strikes: Array<{ strike: number; premium: number | null; flow_count: number }> };
  }>(`/fno/flow/ticker/${encodeURIComponent(symbol.trim().toUpperCase())}`);
  return {
    flows: Array.isArray(data?.flows) ? data.flows : [],
    ticker_summary: data?.ticker_summary ?? { total_premium: null, bullish_pct: 0, top_strikes: [] },
  };
}
