import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import {
  fetchReverseDcf,
  type ReverseDcfBasis,
  type ReverseDcfVerdict,
  type ReverseDcfParams,
} from "../../api/businessResearch";
import { TerminalBadge } from "../terminal/TerminalBadge";
import { TerminalInput } from "../terminal/TerminalInput";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { TerminalTable } from "../terminal/TerminalTable";
import { useT } from "../../i18n";

export type ReverseDcfCardProps = { symbol: string; market?: string; compact?: boolean };

type VerdictMeta = { variant: "danger" | "info" | "neutral" | "success"; label: string };

const VERDICT_META: Record<ReverseDcfVerdict, VerdictMeta> = {
  priced_for_perfection: { variant: "danger", label: "Priced for perfection" },
  demanding: { variant: "danger", label: "Demanding" },
  reasonable: { variant: "info", label: "Reasonable" },
  undemanding: { variant: "success", label: "Undemanding" },
  not_meaningful: { variant: "neutral", label: "Not meaningful" },
};

function fmtPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

// implied_growth_pct (headline + sensitivity grid) is already in percent (19.4 = 19.4%), unlike the
// fractional historical CAGRs that fmtPct scales; formatting it with fmtPct showed "1,937%".
const EMPTY_SENSITIVITY = { discount_rates: [] as number[], terminal_growths: [] as number[], implied_growth_pct: [] as (number | null)[][] };

function fmtPctPoints(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

function heatStyle(value: number | null) {
  if (value == null) return { bg: "transparent", fg: "text-terminal-muted" };
  const min = -5;
  const max = 35;
  const mid = (min + max) / 2;
  const half = (max - min) / 2;
  const t = Math.max(-1, Math.min(1, (value - mid) / half));
  const alpha = 0.12 + Math.min(0.55, Math.abs(t) * 0.55);
  const bg = value < 0 ? `rgba(34,197,94,${alpha.toFixed(2)})` : `rgba(239,68,68,${alpha.toFixed(2)})`;
  return { bg, fg: "text-terminal-text" };
}

function pctLabel(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatAssumption(
  value: number | null,
  currency: string | null,
  opts: { large?: boolean } = {},
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const n = Number(value);
  if (opts.large) {
    if (Math.abs(n) >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
    if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  }
  const num = n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return currency ? `${num} ${currency}` : num;
}

const BASIS_LABELS: Record<ReverseDcfBasis, string> = { fcf: "Free cash flow", net_income: "Net income" };

/** Only what the user has edited, as typed. Anything absent is left to the API's defaults. */
type Overrides = { discount?: string; growth?: string; years?: string; basis?: ReverseDcfBasis };

function parseOverride(text: string | undefined): number | undefined {
  if (text == null || text.trim() === "") return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

function toParams(overrides: Overrides): ReverseDcfParams {
  const params: ReverseDcfParams = {};
  const discount = parseOverride(overrides.discount);
  const growth = parseOverride(overrides.growth);
  const years = parseOverride(overrides.years);
  if (discount !== undefined) params.discount_rate = discount;
  if (growth !== undefined) params.terminal_growth = growth;
  if (years !== undefined) params.years = years;
  if (overrides.basis) params.basis = overrides.basis;
  return params;
}

/** Keyed by symbol so edits, the pending debounce and the previous result never carry over to another company. */
export function ReverseDcfCard(props: ReverseDcfCardProps) {
  return <ReverseDcfCardForSymbol key={props.symbol} {...props} />;
}

function ReverseDcfCardForSymbol({ symbol, compact }: ReverseDcfCardProps) {
  const t = useT();
  const [overrides, setOverrides] = useState<Overrides>({});
  const [applied, setApplied] = useState<ReverseDcfParams>({});

  useEffect(() => {
    const handle = setTimeout(() => setApplied(toParams(overrides)), 400);
    return () => clearTimeout(handle);
  }, [overrides]);

  const edit = (patch: Overrides) => setOverrides((current) => ({ ...current, ...patch }));

  const { data, isLoading, isError, error, isRefetching } = useQuery({
    queryKey: ["reverse-dcf", symbol, applied],
    queryFn: () => fetchReverseDcf(symbol, applied),
    enabled: Boolean(symbol),
    staleTime: 5 * 60 * 1000,
    // Keeps the form mounted (and focused) while an edited assumption is being recalculated.
    placeholderData: keepPreviousData,
  });

  const reverseDcf = data ?? null;

  const assumed = useMemo(() => {
    if (!reverseDcf) return null;
    const rows = [
      { label: t("Price"), value: formatAssumption(reverseDcf.price, reverseDcf.currency) },
      { label: t("Market cap"), value: formatAssumption(reverseDcf.market_cap, reverseDcf.currency, { large: true }) },
      { label: t("Net debt"), value: formatAssumption(reverseDcf.net_debt, reverseDcf.currency, { large: true }) },
      {
        label: t("Base cash flow ({basis})", { basis: t(BASIS_LABELS[reverseDcf.basis]) }),
        value: formatAssumption(reverseDcf.base_cash_flow, reverseDcf.currency, { large: true }),
      },
    ];
    return rows;
  }, [reverseDcf, t]);

  if (isLoading) {
    return (
      <TerminalPanel title={t("Reverse DCF")} subtitle={t("Loading…")}>
        <div className="px-2.5 py-6 text-terminal-muted text-[11px]">{t("Loading reverse DCF…")}</div>
      </TerminalPanel>
    );
  }

  const errorMessage = isError ? (
    <div role="alert" className="rounded-sm border border-terminal-neg bg-terminal-neg/10 px-3 py-2 ot-type-ui text-[11px] text-terminal-neg">
      {error instanceof Error ? error.message : t("Failed to load reverse DCF.")}
    </div>
  ) : null;

  // A rejected edit must leave the inputs on screen so the user can correct it.
  const edited = Object.keys(overrides).length > 0;
  if (errorMessage && !edited) {
    return (
      <TerminalPanel title={t("Reverse DCF")} subtitle={t("Error")}>
        <div className="px-2.5 py-6">{errorMessage}</div>
      </TerminalPanel>
    );
  }

  if (!reverseDcf && !errorMessage) {
    return (
      <TerminalPanel title={t("Reverse DCF")} subtitle={t("Not available yet")}>
        <div className="flex flex-col gap-2 px-2.5 py-6">
          <div className="rounded-sm border border-terminal-border bg-terminal-panel px-3 py-4 ot-type-ui text-center text-[11px] text-terminal-muted">
            {t("No valuation data to build a reverse DCF for this company yet.")}
          </div>
        </div>
      </TerminalPanel>
    );
  }

  if (compact && reverseDcf) {
    const verdict = reverseDcf.verdict;
    const meta = VERDICT_META[verdict];
    // Prefer 5-year CAGRs; many companies only have 3 years of statements from the provider.
    // Never trust a partial payload to have every block: a missing `historical` crashed the Overview tab.
    const h = reverseDcf.historical ?? { revenue_cagr_3y: null, revenue_cagr_5y: null, profit_cagr_3y: null, profit_cagr_5y: null };
    const revYears = h.revenue_cagr_5y != null ? 5 : 3;
    const profitYears = h.profit_cagr_5y != null ? 5 : 3;
    const revenueCagr = h.revenue_cagr_5y ?? h.revenue_cagr_3y;
    const profitCagr = h.profit_cagr_5y ?? h.profit_cagr_3y;
    return (
      <TerminalPanel title={t("Reverse DCF")} subtitle={t("What the price implies")}>
        <div className="flex flex-col gap-3 px-2.5 py-3">
          {verdict === "not_meaningful" ? (
            <div className="rounded-sm border border-terminal-border bg-terminal-panel px-2.5 py-2 ot-type-ui text-terminal-muted text-[11px]">
              {reverseDcf.implied_growth_pct == null
                ? t("Implied growth is not meaningful with the current inputs.")
                : t("There is no positive growth history to compare the implied growth with.")}
            </div>
          ) : null}
          <div className="flex items-baseline justify-between gap-2">
            <span className="ot-type-label uppercase text-terminal-muted text-[10px]">{t("Implied growth")}</span>
            <span className="ot-type-data text-3xl font-semibold text-terminal-text">
              {fmtPctPoints(reverseDcf.implied_growth_pct)}
            </span>
          </div>
          <div className="flex flex-col gap-1 border-t border-terminal-border pt-2 ot-type-ui text-[11px] text-terminal-muted">
            <div className="flex items-center justify-between gap-3">
              <span>{t("Historical {years}y revenue CAGR", { years: revYears })}</span>
              <span className={growthFg(revenueCagr)}>{fmtPct(revenueCagr)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>{t("Historical {years}y profit CAGR", { years: profitYears })}</span>
              <span className={growthFg(profitCagr)}>{fmtPct(profitCagr)}</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="ot-type-label uppercase text-terminal-muted text-[10px]">{t("Read")}</span>
            <TerminalBadge variant={meta.variant}>{t(meta.label)}</TerminalBadge>
          </div>
          <div className="ot-type-ui text-[11px] text-terminal-muted">
            {t("Assumes a {discount} discount rate and {growth} terminal growth over {years} years", {
              discount: pctLabel(reverseDcf.discount_rate),
              growth: pctLabel(reverseDcf.terminal_growth),
              years: reverseDcf.years,
            })}
          </div>
        </div>
      </TerminalPanel>
    );
  }

  return (
    <TerminalPanel
      title={t("Reverse DCF")}
      subtitle={isRefetching ? t("Recalculating…") : t("What growth the price implies")}
      actions={
        isRefetching ? (
          <span className="ot-type-ui text-[10px] text-terminal-muted">{t("Recalculating…")}</span>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 rounded-sm border border-terminal-border bg-terminal-panel p-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className="ot-type-label uppercase text-terminal-muted text-[10px]">{t("Discount rate")}</span>
            <TerminalInput
              as="input"
              type="number"
              size="sm"
              value={overrides.discount ?? String(reverseDcf?.discount_rate ?? "")}
              step="0.01"
              onChange={(e) => edit({ discount: e.target.value })}
              onBlur={(e) => e.target.value.trim() === "" && edit({ discount: undefined })}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="ot-type-label uppercase text-terminal-muted text-[10px]">{t("Terminal growth")}</span>
            <TerminalInput
              as="input"
              type="number"
              size="sm"
              value={overrides.growth ?? String(reverseDcf?.terminal_growth ?? "")}
              step="0.005"
              onChange={(e) => edit({ growth: e.target.value })}
              onBlur={(e) => e.target.value.trim() === "" && edit({ growth: undefined })}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="ot-type-label uppercase text-terminal-muted text-[10px]">{t("Years")}</span>
            <TerminalInput
              as="input"
              type="number"
              size="sm"
              value={overrides.years ?? String(reverseDcf?.years ?? "")}
              step="1"
              onChange={(e) => edit({ years: e.target.value })}
              onBlur={(e) => e.target.value.trim() === "" && edit({ years: undefined })}
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="ot-type-label uppercase text-terminal-muted text-[10px]">{t("Basis")}</span>
            <div className="inline-flex items-center gap-1 rounded-sm border border-terminal-border p-0.5">
              {(Object.keys(BASIS_LABELS) as ReverseDcfBasis[]).map((b) => {
                const active = b === (overrides.basis ?? reverseDcf?.basis);
                return (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={active}
                    onClick={() => edit({ basis: b })}
                    className={[
                      "flex-1 rounded-sm px-2 py-1 ot-type-label text-[10px]",
                      active ? "border-terminal-accent bg-terminal-accent/20 text-terminal-accent" : "text-terminal-muted hover:text-terminal-text",
                    ]
                      .join(" ")
                      .trim()}
                  >
                    {b === "fcf" ? "FCF" : t("Net income")}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {errorMessage}

        {reverseDcf ? (
        <>
        <section className="flex flex-col gap-2">
          <h3 className="ot-type-subheading text-[12px] uppercase text-terminal-muted">{t("Assumptions")}</h3>
          <TerminalTable
            density="compact"
            emptyText={t("No assumptions")}
            rowKey={(r) => r.label}
columns={[
          { key: "label", label: t("Assumption"), render: (row) => <span className="ot-type-data text-[11px] text-terminal-text">{row.label}</span> },
          { key: "value", label: t("Value"), align: "right", render: (row) => <span className="ot-type-data text-right text-[11px] text-terminal-text">{row.value}</span> },
        ]}
            rows={assumed || []}
          />
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="ot-type-subheading text-[12px] uppercase text-terminal-muted">
            {t("Implied growth — sensitivity")}
          </h3>
          <div className="overflow-x-auto">
            <div className="inline-block min-w-full border border-terminal-border bg-terminal-panel">
              <table className="border-collapse">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-terminal-panel px-2 py-1.5 text-left ot-type-label text-[10px] uppercase text-terminal-muted border-r border-terminal-border">
                      {t("Disc. \\ Term.")}
                    </th>
                    {(reverseDcf.sensitivity ?? EMPTY_SENSITIVITY).terminal_growths.map((g, idx) => (
                      <th key={idx} className="px-2 py-1.5 text-right ot-type-label text-[10px] uppercase text-terminal-muted">
                        {pctLabel(g)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(reverseDcf.sensitivity ?? EMPTY_SENSITIVITY).discount_rates.map((r, ri) => (
                    <tr key={ri}>
                      <td className="sticky left-0 z-10 bg-terminal-panel px-2 py-1.5 border-r border-terminal-border ot-type-label text-[10px] text-terminal-text">
                        {pctLabel(r)}
                      </td>
                      {(reverseDcf.sensitivity ?? EMPTY_SENSITIVITY).implied_growth_pct[ri]?.map((cell, ci) => {
                        const style = heatStyle(cell);
                        return (
                          <td
                            key={ci}
                            title={t("Discount {discount} · Terminal {terminal} · Implied growth {growth}", { discount: pctLabel(r), terminal: pctLabel((reverseDcf.sensitivity ?? EMPTY_SENSITIVITY).terminal_growths[ci] ?? 0), growth: fmtPctPoints(cell) })}
                            style={{ background: style.bg }}
                            className={`border-r border-b border-terminal-border px-3 py-1.5 text-center ot-type-data text-[11px] min-w-[56px] ${style.fg}`}
                          >
                            {fmtPctPoints(cell)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {reverseDcf.notes?.length ? (
          <section className="flex flex-col gap-2">
            <h3 className="ot-type-subheading text-[12px] uppercase text-terminal-muted">{t("Notes")}</h3>
            <ul className="space-y-1 ot-type-ui text-[11px] text-terminal-text">
              {reverseDcf.notes.map((note, idx) => (
                <li key={idx} className="flex gap-2 border-l border-terminal-border pl-2">
                  <span className="text-terminal-muted">•</span>
                  <span className="min-w-0 break-words">{note}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        </>
        ) : null}
      </div>
    </TerminalPanel>
  );
}

function growthFg(value: number | null): string {
  if (value == null) return "text-terminal-muted";
  if (value < 0) return "text-terminal-neg";
  if (value > 0.15) return "text-terminal-pos";
  return "text-terminal-text";
}