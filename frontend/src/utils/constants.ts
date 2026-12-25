export const APP_NAME = "OpenTerminalUI";
export const APP_VERSION = "0.9.0";

export const MOMENTUM_ROTATION_BASKET = [
  "RELIANCE",
  "TCS",
  "INFY",
  "HDFCBANK",
  "ICICIBANK",
  "ITC",
  "HINDUNILVR",
  "SBIN",
  "BHARTIARTL",
  "LT",
];

export const MOMENTUM_ROTATION_BASKET_CSV = MOMENTUM_ROTATION_BASKET.join(",");

/** Large-cap US names offered as quick picks when a US market is selected. */
export const US_QUICK_PICK_BASKET = [
  "AAPL",
  "MSFT",
  "NVDA",
  "AMZN",
  "GOOGL",
  "META",
  "TSLA",
  "JPM",
  "V",
  "UNH",
];

/** Quick-pick tickers that belong to the selected market (NSE/BSE → India, else US). */
export function quickPicksForMarket(market: string | null | undefined): string[] {
  const m = String(market || "").toUpperCase();
  return m === "NSE" || m === "BSE" || m === "IN" || m === "INDIA" ? MOMENTUM_ROTATION_BASKET : US_QUICK_PICK_BASKET;
}

export const TIMEFRAMES = [
  { interval: "1m", range: "5d", label: "1m" },
  { interval: "5m", range: "1mo", label: "5m" },
  { interval: "15m", range: "1mo", label: "15m" },
  { interval: "1h", range: "3mo", label: "1h" },
  { interval: "1d", range: "1y", label: "1D" },
  { interval: "1wk", range: "5y", label: "1W" },
  { interval: "1mo", range: "max", label: "1M" }
];
