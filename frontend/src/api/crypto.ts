import { api } from "./base";
import type {
  ChartResponse,
} from "../types";
import type {
  CryptoMarketRow,
  CryptoMarketsQuery,
  CryptoMoverRow,
  CryptoDominanceResponse,
  CryptoIndexResponse,
  CryptoSectorRow,
  CryptoCoinDetail,
} from "./types";

export async function fetchCryptoSearch(q: string): Promise<Array<{ ticker: string; name: string }>> {
  const { data } = await api.get<{ items: Array<{ symbol: string; name: string }> }>("/v1/crypto/search", { params: { q } });
  return (data?.items ?? []).map(item => ({ ticker: item.symbol, name: item.name }));
}

export async function fetchCryptoCandles(symbol: string, interval = "1d", range = "1y"): Promise<ChartResponse> {
  const { data } = await api.get<ChartResponse>("/v1/crypto/candles", {
    params: { symbol, interval, range },
  });
  return data;
}

/** The backend reads snake_case `sort_by`/`sort_order`; accept the camelCase aliases too. */
export function toCryptoMarketsParams(query: number | CryptoMarketsQuery): Record<string, unknown> {
  if (typeof query === "number") return { limit: query };
  const { sortBy, sortOrder, sort_by, sort_order, ...rest } = query;
  const params: Record<string, unknown> = { ...rest };
  const by = sort_by ?? sortBy;
  const order = sort_order ?? sortOrder;
  if (by) params.sort_by = by;
  if (order) params.sort_order = order;
  return params;
}

export async function fetchCryptoMarkets(query: number | CryptoMarketsQuery = 50): Promise<CryptoMarketRow[]> {
  const params = toCryptoMarketsParams(query);
  const { data } = await api.get<{ items: CryptoMarketRow[] }>("/v1/crypto/markets", { params });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchCryptoMovers(metric: string, limit = 20): Promise<CryptoMoverRow[]> {
  const { data } = await api.get<{ items: CryptoMoverRow[] }>(`/v1/crypto/movers/${encodeURIComponent(metric)}`, { params: { limit } });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchCryptoDominance(): Promise<CryptoDominanceResponse> {
  const { data } = await api.get<CryptoDominanceResponse>("/v1/crypto/dominance");
  return data;
}

export async function fetchCryptoIndex(topN = 10): Promise<CryptoIndexResponse> {
  // Backend expects top_n as a query param (GET /v1/crypto/index?top_n=). Using a path
  // segment (/index/10) misses the route, hits the SPA catch-all, and returns HTML — which
  // then crashes the page on indexQuery.data.index_value.toFixed (undefined).
  const { data } = await api.get<CryptoIndexResponse>(`/v1/crypto/index?top_n=${topN}`);
  return data;
}

export async function fetchCryptoSectors(): Promise<CryptoSectorRow[]> {
  const { data } = await api.get<{ items: CryptoSectorRow[] }>("/v1/crypto/sectors");
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchCryptoCoinDetail(symbol: string): Promise<CryptoCoinDetail> {
  const { data } = await api.get<CryptoCoinDetail>(`/v1/crypto/coins/${encodeURIComponent(symbol)}`);
  return data;
}
