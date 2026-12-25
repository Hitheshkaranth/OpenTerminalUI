import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { fetchOptionChain, fetchStrategyPayoff, fetchStrategyPresets, fetchStrategyFromPreset } from "../api/fnoApi";
import { useFnoContext } from "../FnoLayout";
import type { StrategyLeg } from "../types/fno";
import { useDisplayCurrency } from "../../hooks/useDisplayCurrency";
import { useT } from "../../i18n";
import { extractApiErrorMessage } from "../../api/base";

const STORAGE_KEY = "fno_strategy_pending_legs";

// Display names for the backend's preset ids (the id stays the option value / API key).
const PRESET_LABELS: Record<string, string> = {
  bull_call_spread: "Bull Call Spread",
  bear_put_spread: "Bear Put Spread",
  long_straddle: "Long Straddle",
  short_straddle: "Short Straddle",
  long_strangle: "Long Strangle",
  short_strangle: "Short Strangle",
  iron_condor: "Iron Condor",
  iron_butterfly: "Iron Butterfly",
};

function presetLabel(id: string, t: (text: string) => string): string {
  const label = PRESET_LABELS[id];
  return label ? t(label) : id;
}

export function StrategyPage() {
  const t = useT();
  const { symbol, expiry } = useFnoContext();
  const { formatDisplayMoney } = useDisplayCurrency();
  const [legs, setLegs] = useState<StrategyLeg[]>([]);
  const [selectedPreset, setSelectedPreset] = useState<string>("bull_call_spread");
  const [pendingPreset, setPendingPreset] = useState<string | null>(null);
  const [presetError, setPresetError] = useState<string | null>(null);
  const presetAbortRef = useRef<AbortController | null>(null);

  const cancelPendingPreset = useCallback(() => {
    presetAbortRef.current?.abort();
    presetAbortRef.current = null;
    setPendingPreset(null);
  }, []);

  // A manual edit wins over any preset still loading, so a late response can't overwrite it.
  const editLegs = useCallback(
    (update: (prev: StrategyLeg[]) => StrategyLeg[]) => {
      cancelPendingPreset();
      setLegs(update);
    },
    [cancelPendingPreset],
  );

  useEffect(() => () => presetAbortRef.current?.abort(), []);

  const chainQuery = useQuery({
    queryKey: ["fno-strategy-chain", symbol, expiry],
    queryFn: () => fetchOptionChain(symbol, expiry || undefined, 25),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const presetsQuery = useQuery({
    queryKey: ["fno-strategy-presets"],
    queryFn: fetchStrategyPresets,
    staleTime: 5 * 60_000,
  });

  const payoffQuery = useQuery({
    queryKey: ["fno-payoff", legs],
    queryFn: () => fetchStrategyPayoff(legs),
    enabled: legs.length > 0,
    staleTime: 0,
  });

  const strikes = useMemo(
    () => (chainQuery.data?.strikes ?? []).map((r) => Number(r.strike_price)).filter((v) => Number.isFinite(v)),
    [chainQuery.data?.strikes],
  );

  const addDefaultLeg = () => {
    const strike = strikes[Math.floor(strikes.length / 2)] || Number(chainQuery.data?.atm_strike || 0) || 0;
    const priceRow = (chainQuery.data?.strikes ?? []).find((r) => Number(r.strike_price) === strike);
    const premium = Number(priceRow?.ce?.ltp || 0);
    editLegs((prev) => [
      ...prev,
      { type: "CE", strike, action: "buy", premium, lots: 1, lot_size: 50, expiry: chainQuery.data?.expiry_date || expiry || "" },
    ]);
  };

  useEffect(() => {
    const consumePending = () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Array<{ side: "CE" | "PE"; strike: number; ltp: number }>;
        if (!Array.isArray(parsed) || !parsed.length) return;
        editLegs((prev) => [
          ...prev,
          ...parsed.map((item) => ({
            type: item.side,
            strike: Number(item.strike || 0),
            action: "buy" as const,
            premium: Number(item.ltp || 0),
            lots: 1,
            lot_size: 50,
            expiry: chainQuery.data?.expiry_date || expiry || "",
          })),
        ]);
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    };
    consumePending();
    window.addEventListener("fno:add-leg", consumePending as EventListener);
    return () => window.removeEventListener("fno:add-leg", consumePending as EventListener);
  }, [chainQuery.data?.expiry_date, expiry, editLegs]);

  const chartData = useMemo(() => {
    const base = payoffQuery.data?.payoff_at_expiry ?? [];
    return base.map((p) => ({
      ...p,
      profit: p.pnl >= 0 ? p.pnl : null,
      loss: p.pnl < 0 ? p.pnl : null,
    }));
  }, [payoffQuery.data?.payoff_at_expiry]);

  const applyPreset = async (name: string) => {
    presetAbortRef.current?.abort();
    const controller = new AbortController();
    presetAbortRef.current = controller;
    setSelectedPreset(name);
    setPendingPreset(name);
    setPresetError(null);
    try {
      const out = await fetchStrategyFromPreset({ preset: name, symbol, expiry: expiry || undefined }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setLegs(out.legs);
    } catch (error) {
      if (controller.signal.aborted || axios.isCancel(error)) return;
      const timedOut = axios.isAxiosError(error) && error.code === "ECONNABORTED";
      setPresetError(
        timedOut
          ? t("Building {preset} timed out. The option chain may still be loading; try again shortly.", { preset: presetLabel(name, t) })
          : t("Could not build {preset}: {error}", { preset: presetLabel(name, t), error: extractApiErrorMessage(error, t("request failed")) }),
      );
    } finally {
      if (presetAbortRef.current === controller) {
        presetAbortRef.current = null;
        setPendingPreset(null);
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded border border-terminal-border bg-terminal-panel px-3 py-2 text-xs">
        <div className="font-semibold uppercase tracking-wide text-terminal-accent">{t("Strategy Builder")}</div>
        <div className="flex items-center gap-2">
          <span className="text-terminal-muted">{t("Preset")}</span>
          <select className="rounded border border-terminal-border bg-terminal-bg px-2 py-1" value={selectedPreset} onChange={(e) => setSelectedPreset(e.target.value)}>
            {Object.keys((presetsQuery.data ?? {})).map((k) => (
              <option key={k} value={k}>{presetLabel(k, t)}</option>
            ))}
          </select>
          <button className="rounded border border-terminal-border px-2 py-1 text-terminal-accent disabled:opacity-50" onClick={() => void applyPreset(selectedPreset)}>{t("Apply")}</button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 rounded border border-terminal-border bg-terminal-panel px-3 py-2 text-xs">
        {Object.keys((presetsQuery.data ?? {})).slice(0, 8).map((name) => (
          <button
            key={name}
            aria-busy={pendingPreset === name}
            className={`rounded border px-2 py-1 hover:text-terminal-accent ${pendingPreset === name ? "border-terminal-accent text-terminal-accent" : "border-terminal-border text-terminal-muted"}`}
            onClick={() => void applyPreset(name)}
          >
            {presetLabel(name, t)}
          </button>
        ))}
        {pendingPreset ? (
          <span role="status" className="self-center text-terminal-accent">
            {t("Building {preset}…", { preset: presetLabel(pendingPreset, t) })}
          </span>
        ) : null}
      </div>
      {presetError ? (
        <div role="alert" className="rounded border border-terminal-neg/50 bg-terminal-neg/10 px-3 py-2 text-xs text-terminal-neg">
          {presetError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[420px_1fr]">
        <div className="rounded border border-terminal-border bg-terminal-panel p-3">
          <div className="space-y-2">
            {legs.map((leg, idx) => (
              <div key={`leg-${idx}`} className="rounded border border-terminal-border bg-terminal-bg p-2">
                <div className="grid grid-cols-2 gap-2 text-xs md:grid-cols-3">
                  <select value={leg.type} onChange={(e) => editLegs((p) => p.map((x, i) => i === idx ? { ...x, type: e.target.value as "CE" | "PE" } : x))} className="rounded border border-terminal-border bg-terminal-panel px-2 py-1">
                    <option value="CE">CE</option>
                    <option value="PE">PE</option>
                  </select>
                  <select value={leg.action} onChange={(e) => editLegs((p) => p.map((x, i) => i === idx ? { ...x, action: e.target.value as "buy" | "sell" } : x))} className="rounded border border-terminal-border bg-terminal-panel px-2 py-1">
                    <option value="buy">{t("Buy")}</option>
                    <option value="sell">{t("Sell")}</option>
                  </select>
                  <select value={String(leg.strike)} onChange={(e) => editLegs((p) => p.map((x, i) => i === idx ? { ...x, strike: Number(e.target.value) } : x))} className="rounded border border-terminal-border bg-terminal-panel px-2 py-1">
                    {strikes.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <input type="number" value={leg.premium} onChange={(e) => editLegs((p) => p.map((x, i) => i === idx ? { ...x, premium: Number(e.target.value) } : x))} className="rounded border border-terminal-border bg-terminal-panel px-2 py-1" placeholder={t("Premium")} />
                  <input type="number" value={leg.lots} onChange={(e) => editLegs((p) => p.map((x, i) => i === idx ? { ...x, lots: Number(e.target.value || 1) } : x))} className="rounded border border-terminal-border bg-terminal-panel px-2 py-1" placeholder={t("Lots")} />
                  <button className="rounded border border-terminal-neg px-2 py-1 text-terminal-neg" onClick={() => editLegs((p) => p.filter((_, i) => i !== idx))}>{t("Remove")}</button>
                </div>
              </div>
            ))}
            <button className="rounded border border-terminal-border px-2 py-1 text-xs" onClick={addDefaultLeg}>{t("+ Add Leg")}</button>
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded border border-terminal-border bg-terminal-panel p-3">
            <div className="h-72 w-full">
              {!chartData.length ? (
                <div className="flex h-full items-center justify-center text-sm text-terminal-muted">
                  {pendingPreset
                    ? t("Building {preset}…", { preset: presetLabel(pendingPreset, t) })
                    : payoffQuery.isFetching
                    ? t("Calculating payoff…")
                    : payoffQuery.isError
                      ? t("Could not calculate the payoff for these legs.")
                      : t("Add legs or pick a preset to see the payoff at expiry.")}
                </div>
              ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#2a2f3a" />
                  <XAxis dataKey="spot" tick={{ fill: "#8e98a8", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: "#8e98a8", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ border: "1px solid #2a2f3a", background: "#0c0f14", color: "#d8dde7" }} />
                  <ReferenceLine y={0} stroke="#8e98a8" strokeDasharray="4 4" />
                  <Area type="monotone" dataKey="profit" stroke="#00c176" fill="#00c17633" connectNulls />
                  <Area type="monotone" dataKey="loss" stroke="#ff4d4f" fill="#ff4d4f33" connectNulls />
                  <Line type="monotone" dataKey="pnl" stroke="#ff9f1a" dot={false} />
                  {payoffQuery.data?.breakeven_points?.map((b, i) => (
                    <ReferenceLine key={`be-${i}`} x={b} stroke="#ff9f1a" strokeDasharray="2 2" />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
            <div>{t("Name:")} <span className="text-terminal-accent">{payoffQuery.data?.strategy_name ? t(payoffQuery.data.strategy_name) : t("Custom")}</span></div>
            <div>{t("Net Premium:")} {formatDisplayMoney(Number(payoffQuery.data?.net_premium || 0))}</div>
            <div>{t("Max Profit:")} {typeof payoffQuery.data?.max_profit === "number" ? formatDisplayMoney(payoffQuery.data.max_profit) : t(String(payoffQuery.data?.max_profit ?? "-"))}</div>
            <div>{t("Max Loss:")} {typeof payoffQuery.data?.max_loss === "number" ? formatDisplayMoney(payoffQuery.data.max_loss) : t(String(payoffQuery.data?.max_loss ?? "-"))}</div>
            <div>{t("Risk/Reward:")} {Number(payoffQuery.data?.risk_reward_ratio || 0).toFixed(2)}</div>
            <div>{t("Breakeven:")} {(payoffQuery.data?.breakeven_points || []).join(", ") || "-"}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
