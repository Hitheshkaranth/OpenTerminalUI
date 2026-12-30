import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { extractApiErrorMessage } from "../../api/base";
import { createDossier, dossierMarket, emptyDossier, type DossierDraft, type ThesisCondition } from "../../api/researchDossiers";
import type { MetricUnit, UnderwritingMetric, UnderwritingOverview, ValuationCase } from "../../api/underwriting";
import { useT } from "../../i18n";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalInput } from "../terminal/TerminalInput";
import { fmtMetric, type Translate } from "./format";
import { NOTICE } from "./tableStyles";
import type { Scenario } from "./useScenario";

type Criterion = { id: number; metric: string; operator: "gte" | "lte"; threshold: string };
const OPERATORS = { gte: "at least", lte: "at most" } as const;
const CONDITION_UNITS: Record<Exclude<MetricUnit, "currency">, string> = { fraction: "%", multiple: "x", score: "score" };
const NUMBER = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;

/** Thresholds are typed and stored in the unit shown (percent points for ratios). */
export function toCondition(criterion: Criterion, metric: UnderwritingMetric, stamp: number, t: Translate): ThesisCondition | null {
  if (metric.unit === "currency" || !NUMBER.test(criterion.threshold.trim())) return null;
  const threshold = Number(criterion.threshold);
  const unit = CONDITION_UNITS[metric.unit];
  return {
    id: `underwrite-${stamp}-${criterion.id}`,
    label: t("Thesis holds while {metric} is {operator} {number}", {
      metric: t(metric.label),
      operator: t(OPERATORS[criterion.operator]),
      number: unit === "score" ? threshold : `${threshold}${unit}`,
    }),
    metric: metric.key,
    operator: criterion.operator,
    threshold,
    unit,
    enabled: true,
  };
}

export function SaveDossierForm({ data, market, scenario }: { data: UnderwritingOverview; market?: string; scenario: Scenario }) {
  const t = useT();
  const id = useId();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(() => t("{symbol}: underwriting case", { symbol: data.symbol }));
  const [view, setView] = useState("");
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [checked, setChecked] = useState(false);

  const metrics = data.sections.flatMap((section) => section.metrics).filter((m) => m.unit !== "currency" && m.status !== "not_applicable");
  const byKey = new Map(metrics.map((metric) => [metric.key, metric]));
  const update = (row: number, patch: Partial<Criterion>) => setCriteria(criteria.map((item) => (item.id === row ? { ...item, ...patch } : item)));
  const { displayed, status } = scenario;
  const ready = status === "idle" && displayed != null;

  const save = useMutation({
    mutationFn: async (draft: DossierDraft & { valuation_case: ValuationCase }) => createDossier(draft),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["research-dossiers"] }),
  });

  const submit = () => {
    setChecked(true);
    if (!ready || !displayed || !title.trim()) return;
    const now = new Date();
    const conditions = criteria.map((item) => {
      const metric = byKey.get(item.metric);
      return metric ? toCondition(item, metric, now.getTime(), t) : null;
    });
    if (conditions.some((condition) => condition === null)) return;
    const thesis = view.trim();
    save.mutate({
      ...emptyDossier(),
      title: title.trim(),
      symbol: data.symbol,
      market: dossierMarket(market),
      thesis,
      thesis_conditions: conditions as ThesisCondition[],
      monitoring_enabled: conditions.length > 0,
      valuation_case: {
        saved_at: now.toISOString(),
        price: displayed.valuation.price ?? data.price,
        price_currency: data.price_currency,
        statement_currency: data.statement_currency,
        fiscal_end: data.fiscal_end,
        variant_view: thesis,
        assumptions: displayed.assumptions,
        valuation: displayed.valuation,
      },
    });
  };

  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <TerminalButton variant="accent" size="md" aria-expanded={open} aria-controls={`${id}-form`} onClick={() => setOpen(!open)}>
          {t("Save as dossier case")}
        </TerminalButton>
        <p className="min-w-0 flex-1 basis-60 ot-type-ui text-[11px] text-terminal-muted">
          {t("Keep these assumptions and values with your thesis, so you can compare them with later results.")}
        </p>
      </div>
      {open ? (
        <form
          id={`${id}-form`}
          noValidate
          className="grid max-w-3xl gap-4 border-t border-terminal-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label className="grid gap-1 ot-type-ui text-[11px] text-terminal-text">
            {t("Title")}
            <TerminalInput tone="ui" size="md" maxLength={240} value={title} invalid={checked && !title.trim()} aria-invalid={(checked && !title.trim()) || undefined} onChange={(event) => setTitle(event.target.value)} />
            {checked && !title.trim() ? <span role="alert" className="text-terminal-neg">{t("Enter a title.")}</span> : null}
          </label>
          <label className="grid gap-1 ot-type-ui text-[11px] text-terminal-text">
            {t("Thesis: what do you see that the price does not?")}
            <TerminalInput as="textarea" tone="ui" size="md" rows={4} maxLength={20000} value={view} onChange={(event) => setView(event.target.value)} />
          </label>

          <fieldset className="grid gap-2">
            <legend className="ot-type-ui text-[12px] text-terminal-text">{t("Kill criteria (optional)")}</legend>
            <p className="ot-type-ui text-[11px] text-terminal-muted">{t("The condition is marked as breached when the statement stops being true.")}</p>
            {criteria.map((item, index) => {
              const metric = byKey.get(item.metric);
              const unit = metric && metric.unit !== "currency" ? CONDITION_UNITS[metric.unit] : "";
              const bad = checked && !NUMBER.test(item.threshold.trim());
              const n = index + 1;
              return (
                <div key={item.id} className="grid gap-1 border-b border-terminal-border pb-2">
                  <div className="flex flex-wrap items-center gap-2 ot-type-ui text-[11px] text-terminal-text">
                    <span>{t("Thesis holds while")}</span>
                    <TerminalInput as="select" tone="ui" size="sm" className="!w-auto min-w-0 max-w-full" aria-label={t("Metric for criterion {n}", { n })} value={item.metric} onChange={(event) => update(item.id, { metric: event.target.value })}>
                      {metrics.map((option) => <option key={option.key} value={option.key}>{t(option.label)}</option>)}
                    </TerminalInput>
                    <span className="flex items-center gap-2">
                      <TerminalInput as="select" tone="ui" size="sm" className="!w-auto" aria-label={t("Comparison for criterion {n}", { n })} value={item.operator} onChange={(event) => update(item.id, { operator: event.target.value as Criterion["operator"] })}>
                        {(["gte", "lte"] as const).map((op) => <option key={op} value={op}>{t(OPERATORS[op])}</option>)}
                      </TerminalInput>
                      <TerminalInput size="sm" className="!w-20 text-right" inputMode="decimal" aria-label={t("Threshold for criterion {n}", { n })} invalid={bad} aria-invalid={bad || undefined} value={item.threshold} onChange={(event) => update(item.id, { threshold: event.target.value })} />
                      <span>{unit === "score" ? "" : unit}</span>
                    </span>
                    <TerminalButton size="sm" variant="ghost" aria-label={t("Remove criterion {n}", { n })} onClick={() => setCriteria(criteria.filter((other) => other.id !== item.id))} type="button">
                      {t("Remove")}
                    </TerminalButton>
                  </div>
                  {metric ? <span className="ot-type-ui text-[11px] text-terminal-muted">{t("Latest value {value}", { value: fmtMetric(metric.value, metric.unit, data.statement_currency) })}</span> : null}
                  {bad ? <span role="alert" className="ot-type-ui text-[11px] text-terminal-neg">{t("Enter a number for this criterion.")}</span> : null}
                </div>
              );
            })}
            {metrics.length ? (
              <TerminalButton
                type="button"
                size="sm"
                className="justify-self-start"
                onClick={() => {
                  setChecked(false);
                  setCriteria([...criteria, { id: Math.max(0, ...criteria.map((item) => item.id)) + 1, metric: metrics[0].key, operator: "gte", threshold: "" }]);
                }}
              >
                {t("Add criterion")}
              </TerminalButton>
            ) : null}
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <TerminalButton type="submit" variant="accent" size="md" disabled={!ready} loading={save.isPending}>{t("Save case")}</TerminalButton>
            {!ready ? (
              <span className="ot-type-ui text-[11px] text-terminal-muted">
                {status === "pending" ? t("Wait for the recalculation to finish.") : t("Fix the assumptions first: only a valuation shown on screen can be saved.")}
              </span>
            ) : null}
          </div>
        </form>
      ) : null}
      {save.isError ? (
        <div role="alert" className={`${NOTICE} border-terminal-neg text-terminal-text`}>
          {t("The case was not saved: {reason}", { reason: extractApiErrorMessage(save.error, t("Unknown error")) })}
        </div>
      ) : null}
      {save.isSuccess ? (
        <div role="status" className={`${NOTICE} border-terminal-border text-terminal-text`}>
          {t("Case saved.")}{" "}
          <Link className="text-terminal-accent underline" to={`/equity/research-dossiers?id=${encodeURIComponent(save.data.id)}`}>{t("Open it in Research dossiers")}</Link>
        </div>
      ) : null}
    </section>
  );
}
