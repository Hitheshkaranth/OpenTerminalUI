import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity, ShieldAlert, Briefcase,
  RefreshCw, Zap, Database
} from "lucide-react";

import { fetchFeedHealth, fetchKillSwitches, fetchOpsDataQuality, setKillSwitch, type OpsDataQualityReport } from "../api/client";
import type { KillSwitch } from "../types";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { TerminalTabs } from "../components/terminal/TerminalTabs";
import { DataQualityPanel } from "../components/ops/DataQualityPanel";
import { useT } from "../i18n";

/** A dashboard control: runs onClick, or renders disabled with the reason it is unavailable. */
function OpsAction({
  title,
  description,
  onClick,
  unavailable,
}: {
  title: string;
  description?: string;
  onClick?: () => void;
  unavailable?: string;
}) {
  const disabled = !onClick || Boolean(unavailable);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={disabled}
      title={unavailable}
      onClick={disabled ? undefined : onClick}
      className="w-full p-2 border border-terminal-border bg-terminal-panel text-[10px] text-left enabled:hover:bg-terminal-border/20 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <div className={`font-bold mb-1 uppercase ${disabled ? "text-terminal-muted" : "text-terminal-accent"}`}>{title}</div>
      {description ? <div className="text-terminal-dim">{description}</div> : null}
      {unavailable ? <div className="text-terminal-dim italic">{unavailable}</div> : null}
    </button>
  );
}

export function OpsDashboardPage() {
  const t = useT();
  const navigate = useNavigate();
  const [breakerBusy, setBreakerBusy] = useState(false);
  const [feed, setFeed] = useState<Record<string, unknown>>({});
  const [switches, setSwitches] = useState<KillSwitch[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataQuality, setDataQuality] = useState<OpsDataQualityReport | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [health, kill, dq] = await Promise.all([fetchFeedHealth(), fetchKillSwitches(), fetchOpsDataQuality()]);
      setFeed(health);
      setSwitches(kill);
      setDataQuality(dq);
    } catch (e) {
      setMessage(t("Failed to load ops state: {error}", { error: e instanceof Error ? e.message : t("request failed") }));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const tabs = [
    { id: "trader", label: t("TRADER"), icon: <Activity size={14} /> },
    { id: "quant", label: t("QUANT"), icon: <Zap size={14} /> },
    { id: "pm", label: t("PM"), icon: <Briefcase size={14} /> },
    { id: "risk", label: t("RISK"), icon: <ShieldAlert size={14} /> },
    { id: "system", label: t("SYSTEM"), icon: <Database size={14} /> },
  ];

  const [activeTab, setActiveTab] = useState("trader");

  const ordersHalted = switches.some((sw) => sw.scope === "orders" && sw.enabled);

  async function toggleCircuitBreaker() {
    const engage = !ordersHalted;
    const question = engage
      ? t("Engage the circuit breaker? Every new OMS order will be rejected until it is released.")
      : t("Release the circuit breaker and accept new OMS orders again?");
    if (!window.confirm(question)) return;
    setBreakerBusy(true);
    try {
      await setKillSwitch({
        scope: "orders",
        enabled: engage,
        reason: engage ? "Circuit breaker engaged from Ops dashboard" : "Circuit breaker released",
      });
      setMessage(engage ? t("Circuit breaker engaged: new orders are halted.") : t("Circuit breaker released."));
    } catch (e) {
      setMessage(t("FAILED to change {scope}: {error}", { scope: "orders", error: e instanceof Error ? e.message : t("request failed") }));
    } finally {
      setBreakerBusy(false);
    }
    await load();
  }

  return (
    <div className="space-y-3 p-4 font-mono">
      <div className="flex justify-between items-center rounded border border-terminal-border bg-terminal-panel p-3">
        <div>
          <div className="text-sm font-semibold text-terminal-accent uppercase tracking-wider">{t("Operational Workspace Control")}</div>
          <div className="text-[10px] text-terminal-muted">{t("System orchestration & role-based action center")}</div>
        </div>
        <button
          className="rounded border border-terminal-border px-3 py-1 text-xs hover:bg-terminal-border/30 flex items-center gap-2"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          {loading ? t("SYNCING...") : t("SYNC STATE")}
        </button>
      </div>

      <TerminalTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      <div className="mt-3">
        {activeTab === "trader" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TerminalPanel title={t("EXECUTION CONTROL")}>
              <div className="space-y-3 p-1">
                <div className="text-xs text-terminal-muted mb-2">{t("Active session monitoring & order flow controls.")}</div>
                <div className="grid grid-cols-2 gap-2">
                  <OpsAction
                    title={t("Flatten All")}
                    description={t("Emergency exit all active positions.")}
                    unavailable={t("Not available: no broker position feed is connected to flatten.")}
                  />
                  <OpsAction
                    title={t("Cancel Pending")}
                    description={t("Flush all open orders in OMS.")}
                    unavailable={t("Not available: the OMS has no order-cancel endpoint yet.")}
                  />
                </div>
                <div className="text-[10px] text-terminal-muted">
                  {t("To stop new orders now, use the circuit breaker on the RISK tab.")}
                </div>
              </div>
            </TerminalPanel>
            <TerminalPanel title={t("LIVE TAPE")}>
              <div className="h-32 flex items-center justify-center text-xs text-terminal-dim italic">
                {t("No execution feed is connected.")}
              </div>
            </TerminalPanel>
          </div>
        )}

        {activeTab === "quant" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TerminalPanel title={t("MODEL ORCHESTRATION")}>
              <div className="space-y-2 p-1">
                <OpsAction
                  title={t("DEPLOY ALPHA-V3 TO PRODUCTION")}
                  unavailable={t("Not available: model deployment is not connected.")}
                />
                <OpsAction
                  title={t("TRIGGER BATCH BACKTEST (UNIVERSE: NIFTY50)")}
                  description={t("Opens the backtesting workspace.")}
                  onClick={() => navigate("/backtesting")}
                />
              </div>
            </TerminalPanel>
            <TerminalPanel title={t("SIGNAL STATUS")}>
              <div className="p-2 text-[10px] text-terminal-dim italic">
                {t("No live factor health feed is connected.")}
              </div>
            </TerminalPanel>
          </div>
        )}

        {activeTab === "pm" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TerminalPanel title={t("PORTFOLIO REBALANCING")}>
              <div className="p-1 space-y-2">
                <div className="text-[10px] text-terminal-muted mb-2">{t("Drift monitoring & target weight alignment.")}</div>
                <OpsAction
                  title={t("GENERATE REBALANCE ORDERS")}
                  description={t("Opens the portfolio optimizer to compute target weights.")}
                  onClick={() => navigate("/backtesting/portfolio-optimizer")}
                />
                <OpsAction
                  title={t("EXPORT PERFORMANCE REPORT (PDF)")}
                  description={t("Opens scheduled reports.")}
                  onClick={() => navigate("/equity/reports")}
                />
              </div>
            </TerminalPanel>
            <TerminalPanel title={t("CONCENTRATION LIMITS")}>
              <div className="p-2 space-y-2 text-[10px]">
                <div className="text-terminal-dim italic">{t("Sector concentration is shown on the Risk dashboard.")}</div>
                <OpsAction title={t("Open Risk dashboard")} onClick={() => navigate("/equity/risk")} />
              </div>
            </TerminalPanel>
          </div>
        )}

        {activeTab === "risk" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TerminalPanel title={t("RISK PARAMETERS")}>
              <div className="p-1 space-y-2">
                <div className="flex justify-between text-[10px] border-b border-terminal-border/20 pb-1">
                  <span>{t("Order circuit breaker")}</span>
                  <span className={`font-bold ${ordersHalted ? "text-terminal-neg" : "text-terminal-pos"}`}>
                    {ordersHalted ? t("ENGAGED: new OMS orders are rejected") : t("RELEASED")}
                  </span>
                </div>
                <div className="text-[10px] text-terminal-muted">
                  {t("Position and ADV limits are enforced by the OMS server policy on every order.")}
                </div>
                <button
                  className={`w-full mt-2 p-2 border text-[10px] font-bold disabled:opacity-50 ${
                    ordersHalted
                      ? "border-terminal-pos bg-terminal-pos/10 hover:bg-terminal-pos/20 text-terminal-pos"
                      : "border-terminal-border bg-terminal-neg/10 hover:bg-terminal-neg/20 text-terminal-neg"
                  }`}
                  disabled={breakerBusy}
                  onClick={() => void toggleCircuitBreaker()}
                >
                  {ordersHalted ? t("RELEASE CIRCUIT BREAKER") : t("ENGAGE CIRCUIT BREAKER (HARD STOP)")}
                </button>
                {message ? <div role="status" className="text-[10px] text-terminal-muted">{message}</div> : null}
              </div>
            </TerminalPanel>
            <TerminalPanel title={t("STRESS TEST REGIMES")}>
               <div className="space-y-2 p-1">
                  <OpsAction
                    title={t("SIMULATE 2008 CRASH (-40% EQUITY)")}
                    description={t("Opens Risk; run it from the STRESS TEST tab.")}
                    onClick={() => navigate("/equity/risk")}
                  />
                  <OpsAction
                    title={t("SIMULATE COVID-19 SHOCK")}
                    description={t("Opens Risk; run it from the STRESS TEST tab.")}
                    onClick={() => navigate("/equity/risk")}
                  />
               </div>
            </TerminalPanel>
          </div>
        )}

        {activeTab === "system" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-3">
              <TerminalPanel title={t("FEED HEALTH")}>
                <div className="p-1 space-y-1 text-[10px]">
                  <div className="flex justify-between">
                    <span>{t("Feed State")}</span>
                    <span className="text-terminal-pos">{String(feed.feed_state || "ACTIVE")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{t("Kite Stream")}</span>
                    <span className="text-terminal-pos">{String(feed.kite_stream_status || "CONNECTED")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{t("WS Clients")}</span>
                    <span>{String(feed.ws_connected_clients || 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{t("WS Subscriptions")}</span>
                    <span>{String(feed.ws_subscriptions || 0)}</span>
                  </div>
                </div>
              </TerminalPanel>

              <TerminalPanel title={t("SYSTEM MESSAGES")}>
                <div className="h-32 overflow-y-auto p-1 text-[10px] text-terminal-muted italic">
                  {message || t("No new system alerts.")}
                </div>
              </TerminalPanel>

              <DataQualityPanel report={dataQuality} loading={loading} />
            </div>

            <TerminalPanel title={t("KILL SWITCHES")}>
              <div className="space-y-2 p-1">
                {switches.length === 0 && (
                  <div className="text-xs text-terminal-dim italic p-2">{t("No active kill switches configured.")}</div>
                )}
                {switches.map((sw) => (
                  <div key={sw.id} className="flex items-center justify-between border-b border-terminal-border/20 py-2">
                    <div className="text-[10px]">
                      <div className="font-bold text-terminal-accent uppercase">{sw.scope}</div>
                      <div className={sw.enabled ? "text-terminal-neg" : "text-terminal-pos"}>
                        {sw.enabled ? t("INACTIVE (HALTED)") : t("OPERATIONAL")}
                      </div>
                      <div className="text-[9px] text-terminal-muted italic">{sw.reason}</div>
                    </div>
                    <button
                      className={`rounded px-2 py-1 text-[9px] font-bold border transition-colors ${
                        sw.enabled
                          ? "bg-terminal-pos/10 border-terminal-pos text-terminal-pos hover:bg-terminal-pos/20"
                          : "bg-terminal-neg/10 border-terminal-neg text-terminal-neg hover:bg-terminal-neg/20"
                      }`}
                      onClick={async () => {
                        try {
                          await setKillSwitch({
                            scope: sw.scope,
                            enabled: !sw.enabled,
                            reason: !sw.enabled ? "Manual emergency stop" : "Resumed"
                          });
                          setMessage(`${sw.scope} -> ${!sw.enabled ? t("enabled") : t("disabled")}`);
                        } catch (e) {
                          setMessage(t("FAILED to change {scope}: {error}", { scope: sw.scope, error: e instanceof Error ? e.message : t("request failed") }));
                        }
                        await load();
                      }}
                    >
                      {sw.enabled ? t("RESUME") : t("HALT")}
                    </button>
                  </div>
                ))}
              </div>
            </TerminalPanel>
          </div>
        )}
      </div>
    </div>
  );
}
