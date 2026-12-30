import { useQuery } from "@tanstack/react-query";

import { extractApiErrorMessage } from "../../api/base";
import { fetchUnderwriting, type Assumptions, type UnderwritingOverview, type Valuation } from "../../api/underwriting";
import { useT } from "../../i18n";
import { ProvenanceChip } from "../common/ProvenanceChip";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { AnswerStrip } from "./AnswerStrip";
import { backendText } from "./format";
import { ChecksSection, MetricSection } from "./MetricSection";
import { PriceImplied } from "./PriceImplied";
import { RiskRewardBar } from "./RiskRewardBar";
import { SaveDossierForm } from "./SaveDossierForm";
import { ScenarioEditor } from "./ScenarioEditor";
import { NOTICE } from "./tableStyles";
import { useScenario } from "./useScenario";

export type UnderwritingTabProps = { symbol: string; market?: string };

function LoadingState() {
  const t = useT();
  return (
    <TerminalPanel title={t("Underwrite")} subtitle={t("Reading annual statements…")}>
      <div role="status" aria-label={t("Loading underwriting data")} className="grid gap-4 p-1">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="grid gap-2">
              <div className="h-3 w-24 animate-pulse rounded-sm bg-terminal-border motion-reduce:animate-none" />
              <div className="h-7 w-20 animate-pulse rounded-sm bg-terminal-border motion-reduce:animate-none" />
              <div className="h-3 w-36 animate-pulse rounded-sm bg-terminal-border motion-reduce:animate-none" />
            </div>
          ))}
        </div>
        <div className="h-24 animate-pulse rounded-sm bg-terminal-border motion-reduce:animate-none" />
      </div>
    </TerminalPanel>
  );
}

function Message({ title, text, onRetry, busy, alert = false }: { title: string; text: string; onRetry: () => void; busy: boolean; alert?: boolean }) {
  const t = useT();
  return (
    <TerminalPanel title={t("Underwrite")}>
      <div role={alert ? "alert" : undefined} className="grid max-w-prose justify-items-start gap-2 px-1 py-4">
        <h3 className="ot-type-subheading text-[13px] text-terminal-text">{title}</h3>
        <p className="ot-type-ui text-xs leading-relaxed text-terminal-muted">{text}</p>
        <TerminalButton size="md" onClick={onRetry} loading={busy}>{t("Retry")}</TerminalButton>
      </div>
    </TerminalPanel>
  );
}

function SummaryPanel({ data, valuation }: { data: UnderwritingOverview; valuation: Valuation | null }) {
  const t = useT();
  const mismatch = data.price != null && data.price_currency !== data.statement_currency;
  return (
    <TerminalPanel
      title={t("Underwrite")}
      subtitle={data.fiscal_end ? t("Fiscal year ended {date}", { date: data.fiscal_end }) : undefined}
      actions={<ProvenanceChip provenance={data.provenance} />}
      bodyClassName="grid gap-3"
    >
      <AnswerStrip data={data} valuation={valuation} />
      {mismatch ? (
        <p role="note" className={`${NOTICE} border-terminal-warn text-terminal-text`}>
          {t("Statements are in {statement}, the price is in {price}. Values are shown in {statement} and are not compared with the price.", {
            statement: data.statement_currency ?? t("an unknown currency"),
            price: data.price_currency ?? t("an unknown currency"),
          })}
        </p>
      ) : null}
    </TerminalPanel>
  );
}

function DetailPanels({ data, valuation }: { data: UnderwritingOverview; valuation: Valuation | null }) {
  const t = useT();
  const currency = data.statement_currency;
  const notes = [...new Set([...data.notes, ...(valuation?.notes ?? [])])];
  return (
    <>
      <TerminalPanel title={t("The evidence")} subtitle={t("Open a measure to see its calculation")} bodyClassName="!py-0">
        {data.sections.map((section) => (
          <MetricSection
            key={section.key}
            section={section}
            flags={data.flags}
            cashUse={section.key === "capital_allocation" && !data.financial ? data.cash_use : undefined}
            currency={currency}
          />
        ))}
        <ChecksSection checks={data.checks} financial={data.financial} />
      </TerminalPanel>
      {notes.length ? (
        <TerminalPanel title={t("Notes on the data")}>
          <ul className="grid list-disc gap-1 pl-5 ot-type-ui text-[11px] leading-snug text-terminal-muted">
            {notes.map((note) => <li key={note}>{backendText(note, t, [data.statement_currency, data.price_currency])}</li>)}
          </ul>
        </TerminalPanel>
      ) : null}
    </>
  );
}

function UnavailableText({ data }: { data: UnderwritingOverview }) {
  const t = useT();
  return (
    <div className="grid gap-1 py-2">
      <h3 className="ot-type-subheading text-[13px] text-terminal-text">{t("No valuation is available")}</h3>
      <p className="max-w-prose ot-type-ui text-xs leading-relaxed text-terminal-muted">
        {data.valuation_unavailable_reason ? backendText(data.valuation_unavailable_reason, t) : t("The statements do not support a valuation.")}
      </p>
    </div>
  );
}

function ValuedView({ data, defaults, market }: { data: UnderwritingOverview; defaults: Assumptions; market?: string }) {
  const t = useT();
  const scenario = useScenario(data, defaults);
  const shown = scenario.displayed;
  return (
    <>
      <SummaryPanel data={data} valuation={shown?.valuation ?? null} />
      <TerminalPanel title={t("Risk and reward")} subtitle={t("Value per share under three cases you can edit")}>
        <div className="grid gap-x-8 gap-y-6 xl:grid-cols-2">
          <div aria-busy={scenario.status === "pending" || undefined} className="min-w-0">
            {shown ? <RiskRewardBar valuation={shown.valuation} assumptions={shown.assumptions} /> : <UnavailableText data={data} />}
          </div>
          <ScenarioEditor scenario={scenario} model={defaults.model} />
        </div>
      </TerminalPanel>
      {shown ? (
        <TerminalPanel title={t("What the price implies")}>
          <PriceImplied valuation={shown.valuation} />
        </TerminalPanel>
      ) : null}
      <DetailPanels data={data} valuation={shown?.valuation ?? null} />
      {shown ? (
        <TerminalPanel title={t("Keep this case")}>
          <SaveDossierForm data={data} market={market} scenario={scenario} />
        </TerminalPanel>
      ) : null}
    </>
  );
}

export function UnderwritingTab({ symbol, market }: UnderwritingTabProps) {
  const t = useT();
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({
    queryKey: ["underwriting", symbol],
    queryFn: () => fetchUnderwriting(symbol),
    enabled: Boolean(symbol),
    staleTime: 5 * 60_000,
    // A silent refetch would replace the defaults under a case the user is editing.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const retry = () => void refetch();

  if (isPending) return <LoadingState />;
  if (isError && !data) {
    return <Message alert title={t("Underwriting data could not be loaded")} text={extractApiErrorMessage(error, t("Unknown error"))} onRetry={retry} busy={isFetching} />;
  }
  if (!data.periods.length) {
    return (
      <Message
        title={t("No annual statements for {symbol}", { symbol })}
        text={t("The data provider returned no annual statements, so there is nothing to underwrite. Funds, indices and recent listings often have none.")}
        onRetry={retry}
        busy={isFetching}
      />
    );
  }
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2" data-testid="underwriting">
      {data.assumptions ? (
        <ValuedView key={symbol} data={data} defaults={data.assumptions} market={market} />
      ) : (
        <>
          <SummaryPanel data={data} valuation={null} />
          <TerminalPanel title={t("Risk and reward")}><UnavailableText data={data} /></TerminalPanel>
          <DetailPanels data={data} valuation={null} />
        </>
      )}
    </div>
  );
}
