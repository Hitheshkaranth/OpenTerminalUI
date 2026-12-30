import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { CashUse } from "../../api/underwriting";
import { useT } from "../../i18n";
import { fiscalYear, fmtLarge } from "./format";
import { HEADING, NUMBER_CELL, ROW_HEAD, TABLE_HEAD } from "./tableStyles";

type Measure = Exclude<keyof CashUse, "period">;
// Categorical colours checked for contrast and colour-vision separation on the dark and light panels.
const MEASURES: { key: Measure; label: string; color: string; stack: string }[] = [
  { key: "operating_cash_flow", label: "Operating cash flow", color: "#3987e5", stack: "in" },
  { key: "capex", label: "Capital expenditure", color: "#199e70", stack: "out" },
  { key: "acquisitions", label: "Acquisitions", color: "#c98500", stack: "out" },
  { key: "dividends", label: "Dividends", color: "#9085e9", stack: "out" },
  { key: "buybacks", label: "Buybacks", color: "#d55181", stack: "out" },
];
const TICK = { fill: "var(--ot-color-text-muted)", fontSize: 10 };

function CashTooltip({ active, payload, currency }: { active?: boolean; payload?: { payload: CashUse }[]; currency: string | null }) {
  const t = useT();
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-sm border border-terminal-border bg-terminal-panel px-2 py-1.5 ot-type-ui text-[11px] text-terminal-text shadow-lg">
      <div className="mb-1 text-terminal-muted">{fiscalYear(row.period)}</div>
      {MEASURES.map((measure) => (
        <div key={measure.key} className="flex justify-between gap-4">
          <span>{t(measure.label)}</span>
          <span className="ot-type-data">{fmtLarge(row[measure.key], currency)}</span>
        </div>
      ))}
    </div>
  );
}

export function CashUseChart({ rows, currency }: { rows: CashUse[]; currency: string | null }) {
  const t = useT();
  if (!rows.length) return <p className="ot-type-ui text-[11px] text-terminal-muted">{t("No cash flow figures were reported.")}</p>;
  const missing = rows
    .map((row) => ({ year: fiscalYear(row.period), labels: MEASURES.filter((m) => row[m.key] == null).map((m) => t(m.label)) }))
    .filter((row) => row.labels.length > 0);

  return (
    <section className="grid gap-3">
      <h4 className={HEADING}>{t("Where the cash went")}</h4>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {MEASURES.map((measure) => (
          <li key={measure.key} className="inline-flex items-center gap-1.5 ot-type-ui text-[11px] text-terminal-text">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[1px]" style={{ background: measure.color }} />
            {t(measure.label)}
          </li>
        ))}
      </ul>
      <div className="h-52 min-w-0" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} stackOffset="sign" barGap={4} maxBarSize={36}>
            <CartesianGrid vertical={false} stroke="var(--ot-color-border-default)" />
            <XAxis dataKey="period" tickFormatter={fiscalYear} tick={TICK} axisLine={false} tickLine={false} />
            <YAxis width={64} tick={TICK} axisLine={false} tickLine={false} tickFormatter={(value: number) => fmtLarge(value, currency)} />
            <Tooltip cursor={{ fill: "var(--ot-color-border-default)", opacity: 0.35 }} content={<CashTooltip currency={currency} />} />
            <ReferenceLine y={0} stroke="var(--ot-color-text-muted)" />
            {MEASURES.map((measure) => (
              <Bar key={measure.key} dataKey={measure.key} stackId={measure.stack} fill={measure.color} stroke="var(--ot-color-surface-1)" strokeWidth={1} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="ot-type-ui text-[11px] text-terminal-muted">{t("Left bar: cash generated. Right bar: where it was spent. An acquisitions figure below zero is a net disposal.")}</p>
      {missing.length ? (
        <p className="ot-type-ui text-[11px] text-terminal-muted">
          {t("Not reported, so not drawn: {items}", { items: missing.map((row) => `${row.year} (${row.labels.join(", ")})`).join("; ") })}
        </p>
      ) : null}
      <div className="overflow-x-auto focus-visible:outline focus-visible:outline-1 focus-visible:outline-terminal-accent" tabIndex={0} role="region" aria-label={t("Where the cash went")}>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-terminal-border">
              <th scope="col" className={`${TABLE_HEAD} text-left`}>{t("Fiscal year")}</th>
              {rows.map((row) => <th key={row.period} scope="col" className={`${TABLE_HEAD} text-right`}>{fiscalYear(row.period)}</th>)}
            </tr>
          </thead>
          <tbody>
            {MEASURES.map((measure) => (
              <tr key={measure.key} className="border-b border-terminal-border">
                <th scope="row" className={ROW_HEAD}>{t(measure.label)}</th>
                {rows.map((row) => <td key={row.period} className={NUMBER_CELL}>{fmtLarge(row[measure.key], currency)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
