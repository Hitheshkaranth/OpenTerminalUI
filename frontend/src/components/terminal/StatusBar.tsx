import { useEffect, useMemo, useState } from "react";

import { useMarketStatus } from "../../hooks/useStocks";
import { useSettingsStore } from "../../store/settingsStore";
import { useStockStore } from "../../store/stockStore";
import { APP_VERSION } from "../../utils/constants";
import { TerminalBadge } from "./TerminalBadge";
import { useT } from "../../i18n";

function nowLabel(now: Date): string {
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${time} ${tz}`;
}

type Props = {
  tickerOverride?: string | null;
};

export function StatusBar({ tickerOverride }: Props) {
  const t = useT();
  const selectedMarket = useSettingsStore((s) => s.selectedMarket);
  const displayCurrency = useSettingsStore((s) => s.displayCurrency);
  const tickerFromStore = useStockStore((s) => s.ticker);
  const stockLoading = useStockStore((s) => s.loading);
  const stockError = useStockStore((s) => s.error);
  const {
    data: marketStatus,
    isLoading: marketLoading,
    isFetching: marketFetching,
    error: marketError,
  } = useMarketStatus();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const isMock = useMemo(() => {
    const payload = marketStatus as { fallbackEnabled?: boolean; error?: string } | undefined;
    return Boolean(payload?.fallbackEnabled) || Boolean(payload?.error);
  }, [marketStatus]);

  const dataState = useMemo(() => {
    if (marketError || stockError) {
      return { label: "ERROR", variant: "warn" as const };
    }
    if (stockLoading) {
      return { label: "LOADING", variant: "mock" as const };
    }
    if (marketFetching || (marketLoading && !marketStatus)) {
      return { label: "POLLING", variant: "mock" as const };
    }
    if (marketStatus) {
      return { label: "READY", variant: "live" as const };
    }
    return { label: "DISCONNECTED", variant: "neutral" as const };
  }, [marketError, marketFetching, marketLoading, marketStatus, stockError, stockLoading]);
  const ticker = (tickerOverride || tickerFromStore || "").toUpperCase();

  return (
    <div className="border-t border-terminal-border bg-terminal-panel px-3 py-1 text-[11px] uppercase tracking-wide text-terminal-muted">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span>{selectedMarket}</span>
          <span>{displayCurrency}</span>
          <span>{ticker || t("NO-SYMBOL")}</span>
          <TerminalBadge variant={isMock ? "mock" : "live"}>{isMock ? t("MOCK") : t("LIVE")}</TerminalBadge>
          <span className="tabular-nums">{nowLabel(now)}</span>
        </div>
        <div className="flex items-center gap-2 border-l border-terminal-border pl-2">
          <span className="rounded border border-terminal-border px-1.5 py-0.5 text-[10px] text-terminal-accent">
            OpenTerminalUI V{APP_VERSION}
          </span>
          <span>{t("DATA")}</span>
          <TerminalBadge variant={dataState.variant}>{t(dataState.label)}</TerminalBadge>
        </div>
      </div>
    </div>
  );
}
