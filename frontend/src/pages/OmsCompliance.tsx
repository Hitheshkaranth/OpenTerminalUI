import { useEffect, useState } from "react";

import { api, extractApiErrorMessage } from "../api/base";
import { createOmsOrder, fetchAuditEvents, fetchOmsOrders, setRestrictedSymbol } from "../api/client";
import type { AuditEvent, OmsOrder } from "../types";
import { useT } from "../i18n";
import { useDateFormat } from "../i18n/format";

type RestrictedEntry = { id: string; symbol: string; reason: string; active: boolean; created_at: string | null };

async function fetchRestrictedSymbols(): Promise<RestrictedEntry[]> {
  const { data } = await api.get<{ items: RestrictedEntry[] }>("/oms/restricted");
  return Array.isArray(data?.items) ? data.items : [];
}

/** Backend timestamps are naive UTC ISO strings; read them as UTC. */
function parseServerTime(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
}

/** Returns an i18n key describing why the order ticket is invalid, or null. */
export function validateOrderTicket(symbol: string, quantityText: string): string | null {
  if (!symbol.trim()) return "Enter a symbol";
  const trimmed = quantityText.trim();
  if (!trimmed) return "Enter a quantity";
  const quantity = Number(trimmed);
  if (!Number.isFinite(quantity) || quantity <= 0) return "Quantity must be greater than 0";
  return null;
}

const SIDE_LABELS: Record<string, string> = { buy: "BUY", sell: "SELL", long: "LONG", short: "SHORT" };

export function OmsCompliancePage() {
  const t = useT();
  const { formatDateTime } = useDateFormat();
  const [symbol, setSymbol] = useState("RELIANCE");
  const [side, setSide] = useState<"buy" | "sell" | "long" | "short">("buy");
  // Keep the raw text so a cleared field stays empty instead of silently becoming 0.
  const [quantityText, setQuantityText] = useState("10");
  const [orders, setOrders] = useState<OmsOrder[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [restricted, setRestricted] = useState<RestrictedEntry[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);

  async function load() {
    const [o, a, r] = await Promise.all([
      fetchOmsOrders(),
      fetchAuditEvents(),
      // null = the restricted list could not be read (shown as unavailable, never as "none").
      fetchRestrictedSymbols().catch(() => null),
    ]);
    setOrders(o);
    setAudit(a.slice(0, 100));
    setRestricted(r);
  }

  useEffect(() => {
    void load();
  }, []);

  const show = (text: string, isError = false) => {
    setMessage(text);
    setMessageIsError(isError);
  };

  const formatTs = (value: string) => {
    const date = parseServerTime(value);
    return Number.isNaN(date.getTime()) ? value : formatDateTime(date);
  };

  const sideLabel = (value: string) => t(SIDE_LABELS[value.toLowerCase()] ?? value.toUpperCase());
  const statusLabel = (value: string) => t(value.toLowerCase());

  async function liftRestriction(entry: RestrictedEntry) {
    try {
      await setRestrictedSymbol({ symbol: entry.symbol, active: false, reason: entry.reason });
      show(t("Restriction lifted for {symbol}", { symbol: entry.symbol }));
      await load();
    } catch (e) {
      show(t("Restrict failed: {error}", { error: extractApiErrorMessage(e, t("request failed")) }), true);
    }
  }

  const inputClass = "w-full rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs";
  const labelClass = "mb-1 block text-[10px] uppercase text-terminal-muted";

  return (
    <div className="space-y-3 p-4">
      <div className="rounded border border-terminal-border bg-terminal-panel p-3">
        <div className="mb-2 text-sm font-semibold text-terminal-accent">{t("Order Ticket + Compliance")}</div>
        <div className="grid grid-cols-1 items-end gap-2 md:grid-cols-5">
          <label className="block">
            <span className={labelClass}>{t("Symbol")}</span>
            <input className={inputClass} value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
          </label>
          <label className="block">
            <span className={labelClass}>{t("Side")}</span>
            <select className={inputClass} value={side} onChange={(e) => setSide(e.target.value as typeof side)}>
              <option value="buy">{t("BUY")}</option>
              <option value="sell">{t("SELL")}</option>
              <option value="long">{t("LONG")}</option>
              <option value="short">{t("SHORT")}</option>
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>{t("Quantity")}</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              className={inputClass}
              value={quantityText}
              onChange={(e) => setQuantityText(e.target.value)}
            />
          </label>
          <button
            className="rounded border border-terminal-border px-2 py-1 text-xs"
            onClick={async () => {
              const invalid = validateOrderTicket(symbol, quantityText);
              if (invalid) {
                show(t("Order failed: {error}", { error: t(invalid) }), true);
                return;
              }
              try {
                const out = await createOmsOrder({ symbol: symbol.trim(), side, quantity: Number(quantityText), simulate_fill: true });
                show(t("Order {status}: {id}", { status: statusLabel(out.order.status), id: out.order.id }));
                await load();
              } catch (e) {
                show(t("Order failed: {error}", { error: extractApiErrorMessage(e, t("request failed")) }), true);
              }
            }}
          >
            {t("Submit Order")}
          </button>
          <button
            className="rounded border border-terminal-neg px-2 py-1 text-xs text-terminal-neg"
            onClick={async () => {
              if (!symbol.trim()) {
                show(t("Restrict failed: {error}", { error: t("Enter a symbol") }), true);
                return;
              }
              try {
                await setRestrictedSymbol({ symbol: symbol.trim(), active: true, reason: "Manual compliance restriction" });
                show(t("Restricted {symbol}", { symbol: symbol.trim() }));
                await load();
              } catch (e) {
                show(t("Restrict failed: {error}", { error: extractApiErrorMessage(e, t("request failed")) }), true);
              }
            }}
          >
            {t("Restrict Symbol")}
          </button>
        </div>
        {message && (
          <div role="status" className={`mt-2 text-xs ${messageIsError ? "text-terminal-neg" : "text-terminal-muted"}`}>
            {message}
          </div>
        )}
      </div>

      <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
        <div className="mb-2 font-semibold">{t("Restricted Symbols")}</div>
        {restricted == null ? (
          <div className="text-terminal-muted">{t("The restricted list is unavailable right now.")}</div>
        ) : restricted.length === 0 ? (
          <div className="text-terminal-muted">{t("No symbols are restricted.")}</div>
        ) : (
          <div className="space-y-1">
            {restricted.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <span className="font-semibold">{r.symbol}</span>
                {r.reason ? <span className="text-terminal-muted">{r.reason}</span> : null}
                <button
                  className="ml-auto rounded border border-terminal-border px-2 py-0.5 text-[11px]"
                  onClick={() => void liftRestriction(r)}
                >
                  {t("Lift restriction")}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
        <div className="mb-2 font-semibold">{t("Orders")}</div>
        {orders.length === 0 ? (
          <div className="text-terminal-muted">{t("No orders recorded.")}</div>
        ) : (
          <div className="space-y-1">
            {orders.map((o) => (
              <div key={o.id}>
                {formatTs(o.created_at)} | {o.symbol} | {sideLabel(o.side)} {o.quantity} | {statusLabel(o.status)}
                {o.rejection_reason ? ` | ${o.rejection_reason}` : ""}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded border border-terminal-border bg-terminal-panel p-3 text-xs">
        <div className="mb-2 font-semibold">{t("Audit Log")}</div>
        {audit.length === 0 ? (
          <div className="text-terminal-muted">{t("No audit events yet.")}</div>
        ) : (
          <div className="space-y-1">
            {audit.map((a) => (
              <div key={a.id}>
                {formatTs(a.created_at)} | {a.event_type} | {a.entity_type}:{a.entity_id || "-"}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
