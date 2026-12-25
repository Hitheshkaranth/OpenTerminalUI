import { useMemo, useState } from "react";

import { addTaxLot, realizeTaxLots } from "../../api/client";
import type { TaxLotSummary } from "../../types";
import { formatMoney } from "../../utils/formatters";
import { useT } from "../../i18n";
import { useSettingsStore } from "../../store/settingsStore";
import { apiErrorMessage } from "../../utils/apiErrorDetail";

const inputClass = "w-full rounded border border-terminal-border bg-terminal-bg px-2 py-2 text-xs";
const labelClass = "flex flex-col gap-1 text-[10px] uppercase tracking-wide text-terminal-muted";

export function TaxLotManager({ data, onRefresh }: { data: TaxLotSummary | null; onRefresh: () => Promise<void> }) {
  const t = useT();
  const [ticker, setTicker] = useState("RELIANCE");
  const [qty, setQty] = useState(10);
  const [buyPrice, setBuyPrice] = useState(1000);
  const [buyDate, setBuyDate] = useState(new Date().toISOString().slice(0, 10));
  const [sellQty, setSellQty] = useState(5);
  const [sellPrice, setSellPrice] = useState(1200);
  const [sellDate, setSellDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<"FIFO" | "LIFO" | "SPECIFIC">("FIFO");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const selectedCountry = useSettingsStore((s) => s.selectedCountry);
  const currency = selectedCountry === "US" ? "USD" : "INR";
  const money = (value?: number | null) => formatMoney(value, currency);

  const rows = data?.lots ?? [];
  const unrealized = data?.unrealized_gain_total ?? 0;
  const validate = (symbol: string, quantity: number, price: number, date: string): string | null => {
    if (!symbol.trim()) return t("Ticker is required");
    if (!Number.isFinite(quantity) || quantity <= 0) return t("Quantity must be greater than 0");
    if (!Number.isFinite(price) || price <= 0) return t("Price must be greater than 0");
    if (!date) return t("Date is required");
    return null;
  };
  const lotsByTicker = useMemo(() => rows.filter((r) => r.ticker === ticker.toUpperCase()), [rows, ticker]);

  return (
    <div className="rounded border border-terminal-border bg-terminal-panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold text-terminal-accent">{t("Tax Lot Manager")}</div>
        <div className="text-xs text-terminal-muted">{t("Unrealized:")} {money(unrealized)}</div>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
        <label className={labelClass}>{t("Ticker")}<input className={inputClass} value={ticker} placeholder="RELIANCE" onChange={(e) => setTicker(e.target.value.toUpperCase())} /></label>
        <label className={labelClass}>{t("Quantity")}<input className={inputClass} type="number" min={0} value={qty} onChange={(e) => setQty(Number(e.target.value))} /></label>
        <label className={labelClass}>{t("Buy price")}<input className={inputClass} type="number" min={0} step="any" value={buyPrice} onChange={(e) => setBuyPrice(Number(e.target.value))} /></label>
        <label className={labelClass}>{t("Buy date")}<input className={inputClass} type="date" value={buyDate} onChange={(e) => setBuyDate(e.target.value)} /></label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          className="rounded border border-terminal-accent px-3 py-2 text-xs text-terminal-accent"
          onClick={async () => {
            const invalid = validate(ticker, qty, buyPrice, buyDate);
            if (invalid) {
              setMessage({ text: invalid, error: true });
              return;
            }
            try {
              await addTaxLot({ ticker: ticker.trim().toUpperCase(), quantity: qty, buy_price: buyPrice, buy_date: buyDate });
              await onRefresh();
              setMessage({ text: t("Tax lot added"), error: false });
            } catch (e) {
              setMessage({ text: apiErrorMessage(e, t("Failed to add tax lot")), error: true });
            }
          }}
        >
          {t("Add Lot")}
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 items-end gap-2 md:grid-cols-5">
        <label className={labelClass}>{t("Sell quantity")}<input className={inputClass} type="number" min={0} value={sellQty} onChange={(e) => setSellQty(Number(e.target.value))} /></label>
        <label className={labelClass}>{t("Sell price")}<input className={inputClass} type="number" min={0} step="any" value={sellPrice} onChange={(e) => setSellPrice(Number(e.target.value))} /></label>
        <label className={labelClass}>{t("Sell date")}<input className={inputClass} type="date" value={sellDate} onChange={(e) => setSellDate(e.target.value)} /></label>
        <label className={labelClass}>{t("Lot method")}
          <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value as "FIFO" | "LIFO" | "SPECIFIC") }>
            <option value="FIFO">FIFO</option>
            <option value="LIFO">LIFO</option>
            <option value="SPECIFIC">{t("Specific")}</option>
          </select>
        </label>
        <button
          className="rounded border border-terminal-border px-3 py-2 text-xs text-terminal-text"
          onClick={async () => {
            const invalid = validate(ticker, sellQty, sellPrice, sellDate);
            if (invalid) {
              setMessage({ text: invalid, error: true });
              return;
            }
            try {
              const specific_lot_ids = method === "SPECIFIC" ? lotsByTicker.filter((x) => x.remaining_quantity > 0).slice(0, Math.ceil(sellQty)).map((x) => x.id) : undefined;
              const out = await realizeTaxLots({ ticker, quantity: sellQty, sell_price: sellPrice, sell_date: sellDate, method, specific_lot_ids });
              await onRefresh();
              setMessage({ text: t("Realized gain: {total} | STCG {stcg} | LTCG {ltcg}", { total: money(out.realized_gain_total), stcg: money(out.short_term_gain), ltcg: money(out.long_term_gain) }), error: false });
            } catch (e) {
              setMessage({ text: apiErrorMessage(e, t("Failed to realize lots")), error: true });
            }
          }}
        >
          {t("Realize")}
        </button>
      </div>

      {message ? (
        <div role={message.error ? "alert" : "status"} className={`mt-2 text-xs ${message.error ? "text-terminal-neg" : "text-terminal-muted"}`}>{message.text}</div>
      ) : null}

      <div className="mt-3 max-h-56 overflow-auto">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-terminal-border text-terminal-muted">
              <th className="px-2 py-1 text-left">ID</th>
              <th className="px-2 py-1 text-left">{t("Ticker")}</th>
              <th className="px-2 py-1 text-right">{t("Qty")}</th>
              <th className="px-2 py-1 text-right">{t("Remain")}</th>
              <th className="px-2 py-1 text-right">{t("Buy")}</th>
              <th className="px-2 py-1 text-left">{t("Date")}</th>
              <th className="px-2 py-1 text-right">{t("Unrealized")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-terminal-border/50">
                <td className="px-2 py-1">{r.id}</td>
                <td className="px-2 py-1">{r.ticker}</td>
                <td className="px-2 py-1 text-right">{r.quantity}</td>
                <td className="px-2 py-1 text-right">{r.remaining_quantity}</td>
                <td className="px-2 py-1 text-right">{money(r.buy_price)}</td>
                <td className="px-2 py-1">{r.buy_date}</td>
                <td className="px-2 py-1 text-right">{money(r.unrealized_gain ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
