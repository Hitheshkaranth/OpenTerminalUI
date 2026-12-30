import { Check, ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleMinus, Info, Minus, TriangleAlert, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { CashUse, MetricStatus, UnderwritingChecks, UnderwritingFlag, UnderwritingMetric, UnderwritingSection } from "../../api/underwriting";
import { useT } from "../../i18n";
import { CashUseChart } from "./CashUseChart";
import { backendText, DASH, fiscalYear, fmtMetric, inputNames, nullReason } from "./format";

const FOCUS = "outline-none focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-terminal-accent";
const SUMMARY = `flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden hover:bg-terminal-bg ${FOCUS}`;
const CHEVRON = "shrink-0 text-terminal-muted transition-transform motion-reduce:transition-none";

const STATUS: Record<MetricStatus, { label: string; icon: typeof Check; tone: string }> = {
  ok: { label: "Reported@@metric", icon: CircleCheck, tone: "text-terminal-muted" },
  partial: { label: "Uses a substitute", icon: CircleAlert, tone: "text-terminal-warn" },
  missing: { label: "Missing data", icon: CircleDashed, tone: "text-terminal-warn" },
  not_applicable: { label: "Not applicable", icon: CircleMinus, tone: "text-terminal-muted" },
};

function StatusText({ status }: { status: MetricStatus }) {
  const t = useT();
  const { label, icon: Icon, tone } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ot-type-ui text-[11px] ${tone}`}>
      <Icon size={12} aria-hidden="true" />
      {t(label)}
    </span>
  );
}

/** Gaps stay gaps: a year without a value breaks the line. */
export function sparkSegments(values: (number | null)[], width: number, height: number): string[] {
  const known = values.filter((value): value is number => value != null);
  if (known.length < 2) return [];
  const low = Math.min(...known);
  const span = Math.max(...known) - low;
  const segments: string[][] = [[]];
  values.forEach((value, index) => {
    if (value == null) {
      segments.push([]);
      return;
    }
    const x = 2 + (index / (values.length - 1)) * (width - 4);
    const y = span === 0 ? height / 2 : height - 2 - ((value - low) / span) * (height - 4);
    segments[segments.length - 1].push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  return segments.filter((points) => points.length > 1).map((points) => points.join(" "));
}

function Sparkline({ metric }: { metric: UnderwritingMetric }) {
  const lines = sparkSegments(metric.series.map((point) => point.value), 72, 20);
  return (
    <svg width="72" height="20" aria-hidden="true" className="shrink-0 text-terminal-muted">
      {lines.map((points) => (
        <polyline key={points} points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[7rem_1fr] sm:gap-2">
      <dt className="text-terminal-muted">{term}</dt>
      <dd className="min-w-0 break-words text-terminal-text">{children}</dd>
    </div>
  );
}

function MetricRow({ metric, currency }: { metric: UnderwritingMetric; currency: string | null }) {
  const t = useT();
  return (
    <details className="group/metric border-b border-terminal-border last:border-b-0" data-testid={`metric-${metric.key}`}>
      <summary className={`${SUMMARY} px-1 py-2`}>
        <ChevronRight size={12} aria-hidden="true" className={`${CHEVRON} group-open/metric:rotate-90`} />
        <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_72px_5.5rem_9rem]">
          <span className="min-w-0 ot-type-ui text-xs text-terminal-text">
            {t(metric.label)}
            {metric.value == null ? <span className="block text-[11px] text-terminal-muted">{nullReason(metric, t)}</span> : null}
          </span>
          <span className="order-3 sm:order-none"><Sparkline metric={metric} /></span>
          <span className="text-right ot-type-data text-xs font-semibold tabular-nums text-terminal-text">{fmtMetric(metric.value, metric.unit, currency)}</span>
          <span className="order-4 text-right sm:order-none sm:text-left"><StatusText status={metric.status} /></span>
        </span>
      </summary>
      <dl className="grid gap-2 pb-3 pl-6 pr-1 ot-type-ui text-[11px]">
        <Detail term={t("Formula@@underwrite")}>{backendText(metric.formula, t)}</Detail>
        <Detail term={t("Period")}>{metric.period ?? DASH}</Detail>
        <Detail term={t("Source")}>{metric.source ?? DASH}</Detail>
        <Detail term={t("Missing inputs")}>{metric.missing.length ? inputNames(metric.missing, t) : t("None@@inputs")}</Detail>
        {metric.note ? <Detail term={t("Note")}>{backendText(metric.note, t, [currency])}</Detail> : null}
        {metric.series.length ? (
          <Detail term={t("History")}>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {metric.series.map((point) => (
                <li key={point.period}>
                  <span className="text-terminal-muted">{fiscalYear(point.period)}</span>{" "}
                  <span className="ot-type-data tabular-nums">{fmtMetric(point.value, metric.unit, currency)}</span>
                </li>
              ))}
            </ul>
          </Detail>
        ) : null}
      </dl>
    </details>
  );
}

function Disclosure({ title, summary, children, testId }: { title: string; summary: string; children: (open: boolean) => ReactNode; testId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group/section border-b border-terminal-border last:border-b-0"
      data-testid={testId}
      onToggle={(event) => {
        // Nested metric rows toggle too; only this element's own state counts.
        if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
      }}
    >
      <summary className={`${SUMMARY} min-h-10 flex-wrap px-1 py-2`}>
        <ChevronRight size={14} aria-hidden="true" className={`${CHEVRON} group-open/section:rotate-90`} />
        <h3 className="ot-type-subheading text-[13px] text-terminal-text">{title}</h3>
        <span className="ml-auto ot-type-ui text-[11px] text-terminal-muted">{summary}</span>
      </summary>
      <div className="grid gap-3 pb-3 sm:pl-5">{children(open)}</div>
    </details>
  );
}

function Flags({ flags, currency }: { flags: UnderwritingFlag[]; currency: string | null }) {
  const t = useT();
  if (!flags.length) return null;
  return (
    <ul className="grid gap-1.5" aria-label={t("Flags")}>
      {flags.map((flag) => {
        const Icon = flag.severity === "warn" ? TriangleAlert : Info;
        return (
          <li key={flag.key} className="flex items-start gap-2 ot-type-ui text-[11px] leading-snug text-terminal-text">
            <Icon size={13} aria-hidden="true" className={`mt-px shrink-0 ${flag.severity === "warn" ? "text-terminal-warn" : "text-terminal-muted"}`} />
            <span>
              <strong className="font-semibold">{flag.severity === "warn" ? t("Look closer") : t("For information")}:</strong> {backendText(flag.text, t, [currency])}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function MetricSection({ section, flags, cashUse, currency }: { section: UnderwritingSection; flags: UnderwritingFlag[]; cashUse?: CashUse[]; currency: string | null }) {
  const t = useT();
  const own = flags.filter((flag) => flag.section === section.key);
  const available = section.metrics.filter((metric) => metric.value != null).length;
  const parts = [t("{available} of {total} measures available", { available, total: section.metrics.length })];
  if (own.length) parts.push(own.length === 1 ? t("1 flag") : t("{count} flags", { count: own.length }));
  return (
    <Disclosure title={t(section.title)} summary={parts.join(" · ")} testId={`section-${section.key}`}>
      {(open) => (
        <>
          <Flags flags={own} currency={currency} />
          <div>{section.metrics.map((metric) => <MetricRow key={metric.key} metric={metric} currency={currency} />)}</div>
          {cashUse && open ? <CashUseChart rows={cashUse} currency={currency} /> : null}
        </>
      )}
    </Disclosure>
  );
}

const CHECK_STATUS = {
  pass: { label: "Passed@@check", icon: Check, tone: "text-terminal-pos" },
  fail: { label: "Not passed@@check", icon: X, tone: "text-terminal-neg" },
  not_evaluated: { label: "Not evaluated@@check", icon: Minus, tone: "text-terminal-muted" },
} as const;

export function ChecksSection({ checks, financial }: { checks: UnderwritingChecks | null; financial: boolean }) {
  const t = useT();
  const summary = checks
    ? checks.evaluated
      ? t("{passed} of {evaluated} checks passed", { passed: checks.passed, evaluated: checks.evaluated })
      : t("No check could be evaluated")
    : t("Not applicable");
  const skipped = checks ? checks.total - checks.evaluated : 0;
  return (
    <Disclosure title={t("All checks")} summary={summary} testId="section-checks">
      {() => (
        <>
          <p className="ot-type-ui text-[11px] text-terminal-muted">
            {checks
              ? t("Nine year-over-year accounting tests (Piotroski). A direction of travel, not a verdict.")
              : financial
                ? t("These checks are built for non-financial companies and are not applied to banks and insurers.")
                : t("Not enough statements to run the checks.")}
            {skipped > 0 ? ` ${t("{count} could not be evaluated and are not counted.", { count: skipped })}` : null}
          </p>
          {checks ? (
            <ul>
              {checks.items.map((item) => {
                const { label, icon: Icon, tone } = CHECK_STATUS[item.status];
                return (
                  <li key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-terminal-border py-2 last:border-b-0">
                    <div className="min-w-0">
                      <div className="ot-type-ui text-xs text-terminal-text">{t(item.label)}</div>
                      <div className="ot-type-ui text-[11px] text-terminal-muted">
                        {item.status === "not_evaluated" && item.missing.length
                          ? t("Missing: {inputs}", { inputs: inputNames(item.missing, t) })
                          : backendText(item.detail, t)}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 self-start ot-type-ui text-[11px] text-terminal-text">
                      <Icon size={13} aria-hidden="true" className={tone} />
                      {t(label)}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      )}
    </Disclosure>
  );
}
