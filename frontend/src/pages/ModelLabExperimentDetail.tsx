import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getModelExperiment, runModelExperiment, runModelParamSweep, runModelWalkForward } from "../api/client";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { useT } from "../i18n";
import { extractApiErrorMessage } from "../api/base";
import { openTearSheet as openAuthedTearSheet } from "../lib/openTearSheet";

function isCompletedStatus(status: string): boolean {
  return status === "succeeded" || status === "completed" || status === "done";
}

function isActiveStatus(status: string): boolean {
  return status === "queued" || status === "running";
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

type WalkForwardFold = {
  fold: number;
  in_sample_sharpe: number;
  out_sample_sharpe: number;
  in_sample_return: number;
  out_sample_return: number;
};
type WalkForwardResult = {
  kind: "walk-forward";
  run_id?: string;
  train_window_days?: number;
  test_window_days?: number;
  validation?: { folds?: WalkForwardFold[]; summary?: { avg_in_sample_sharpe?: number; avg_out_sample_sharpe?: number; degradation?: number } };
};
type SweepRow = {
  params: Record<string, unknown>;
  status: string;
  total_return?: number;
  sharpe?: number;
  max_drawdown?: number;
  calmar?: number;
};
type SweepResult = { kind: "sweep"; grid_keys?: string[]; total_combinations?: number; results?: SweepRow[]; best?: SweepRow | null };
export type RobustnessResult = WalkForwardResult | SweepResult | { kind: "error"; message: string };

const num = (value: unknown, digits = 2) =>
  typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "-";
const pct = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : "-";

export function RobustnessOutput({ result, t }: { result: RobustnessResult | null; t: Translate }) {
  if (!result) return <div className="text-[11px] text-terminal-muted">{t("No run yet.")}</div>;
  if (result.kind === "error") return <div className="text-[11px] text-terminal-neg" role="alert">{result.message}</div>;
  const cell = "px-2 py-1 text-right tabular-nums";
  const head = "px-2 py-1 text-right font-normal";
  if (result.kind === "walk-forward") {
    const folds = result.validation?.folds ?? [];
    const summary = result.validation?.summary ?? {};
    return (
      <div className="space-y-2 text-[11px]" data-testid="robustness-walk-forward">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-terminal-muted">
          <span>{t("Walk-Forward")}</span>
          <span>{t("Train days")}: {result.train_window_days ?? "-"}</span>
          <span>{t("Test days")}: {result.test_window_days ?? "-"}</span>
          <span>{t("Avg in-sample Sharpe")}: <span className="text-terminal-text">{num(summary.avg_in_sample_sharpe)}</span></span>
          <span>{t("Avg out-of-sample Sharpe")}: <span className="text-terminal-text">{num(summary.avg_out_sample_sharpe)}</span></span>
          <span>{t("Degradation")}: <span className="text-terminal-text">{num(summary.degradation)}</span></span>
        </div>
        {folds.length ? (
          <div className="max-h-64 overflow-auto">
            <table className="min-w-full">
              <thead className="text-terminal-muted">
                <tr className="border-b border-terminal-border">
                  <th className="px-2 py-1 text-left font-normal">{t("Fold")}</th>
                  <th className={head}>{t("In-sample Sharpe")}</th>
                  <th className={head}>{t("Out-of-sample Sharpe")}</th>
                  <th className={head}>{t("In-sample return")}</th>
                  <th className={head}>{t("Out-of-sample return")}</th>
                </tr>
              </thead>
              <tbody>
                {folds.map((fold) => (
                  <tr key={fold.fold} className="border-b border-terminal-border/40">
                    <td className="px-2 py-1">{fold.fold}</td>
                    <td className={cell}>{num(fold.in_sample_sharpe)}</td>
                    <td className={cell}>{num(fold.out_sample_sharpe)}</td>
                    <td className={cell}>{pct(fold.in_sample_return)}</td>
                    <td className={cell}>{pct(fold.out_sample_return)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-terminal-muted">{t("Not enough history to build walk-forward folds.")}</div>
        )}
      </div>
    );
  }
  const keys = result.grid_keys ?? [];
  const rows = result.results ?? [];
  const best = result.best ?? null;
  const paramText = (params: Record<string, unknown>) => keys.map((key) => `${key}=${String(params?.[key])}`).join(", ");
  return (
    <div className="space-y-2 text-[11px]" data-testid="robustness-sweep">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-terminal-muted">
        <span>{t("Parameter Sweep")}</span>
        <span>{t("Combinations")}: {result.total_combinations ?? rows.length}</span>
        <span>{t("Best")}: <span className="text-terminal-text">{best ? paramText(best.params) : "-"}</span></span>
      </div>
      <div className="max-h-64 overflow-auto">
        <table className="min-w-full">
          <thead className="text-terminal-muted">
            <tr className="border-b border-terminal-border">
              {keys.map((key) => <th key={key} className="px-2 py-1 text-left font-normal">{key}</th>)}
              <th className="px-2 py-1 text-left font-normal">{t("Status")}</th>
              <th className={head}>{t("Total return")}</th>
              <th className={head}>{t("Sharpe")}</th>
              <th className={head}>{t("Max drawdown")}</th>
              <th className={head}>{t("Calmar")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className={`border-b border-terminal-border/40 ${best === row || (best && paramText(best.params) === paramText(row.params)) ? "text-terminal-accent" : ""}`}>
                {keys.map((key) => <td key={key} className="px-2 py-1">{String(row.params?.[key])}</td>)}
                <td className="px-2 py-1">{runStatusLabel(row.status, t)}</td>
                <td className={cell}>{pct(row.total_return)}</td>
                <td className={cell}>{num(row.sharpe)}</td>
                <td className={cell}>{pct(row.max_drawdown)}</td>
                <td className={cell}>{num(row.calmar)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const RUN_STATUS_LABELS: Record<string, string> = {
  queued: "Queued", running: "Running", succeeded: "Succeeded", completed: "Succeeded", done: "Succeeded", failed: "Failed",
};
function runStatusLabel(status: string, t: Translate): string {
  const label = RUN_STATUS_LABELS[String(status || "").toLowerCase()];
  return label ? t(label) : status;
}

export function ModelLabExperimentDetailPage() {
  const t = useT();
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [wfTrain, setWfTrain] = useState(252);
  const [wfTest, setWfTest] = useState(63);
  const [sweepGrid, setSweepGrid] = useState('{"short_window":[10,20],"long_window":[50,100]}');
  const [sweepMax, setSweepMax] = useState(16);
  const [robustnessOutput, setRobustnessOutput] = useState<RobustnessResult | null>(null);

  const detailQuery = useQuery({
    queryKey: ["model-lab", "experiment", id],
    queryFn: () => getModelExperiment(id),
    enabled: Boolean(id),
    // Poll only while a run is still queued or running.
    refetchInterval: (query) => ((query.state.data?.runs ?? []).some((run) => isActiveStatus(run.status)) ? 2000 : false),
  });

  const runMutation = useMutation({
    mutationFn: () => runModelExperiment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["model-lab", "experiment", id] });
    },
  });

  const newestRunId = useMemo(() => detailQuery.data?.runs?.[0]?.id || null, [detailQuery.data]);
  const openTearSheet = (runId: string) => {
    void openAuthedTearSheet("model-lab", runId, t);
  };

  const runWalkForwardMutation = useMutation({
    mutationFn: () => runModelWalkForward(id, { train_window_days: wfTrain, test_window_days: wfTest }),
    onSuccess: (payload) => setRobustnessOutput({ kind: "walk-forward", ...(payload as Omit<WalkForwardResult, "kind">) }),
    onError: (error) => setRobustnessOutput({ kind: "error", message: t("Walk-forward failed: {error}", { error: extractApiErrorMessage(error, t("Request failed.")) }) }),
  });

  const runSweepMutation = useMutation({
    mutationFn: async () => {
      const grid = JSON.parse(sweepGrid) as Record<string, Array<number | string | boolean>>;
      return runModelParamSweep(id, { grid, max_combinations: sweepMax });
    },
    onSuccess: (payload) => setRobustnessOutput({ kind: "sweep", ...(payload as Omit<SweepResult, "kind">) }),
    onError: () => setRobustnessOutput({ kind: "error", message: t("Failed to run sweep; check grid JSON and bound.") }),
  });

  if (!id) {
    return <div className="p-3 text-sm text-terminal-neg">{t("Missing experiment id.")}</div>;
  }

  return (
    <div className="space-y-3 p-3">
      <TerminalPanel title={t("Model Lab / Experiment")} subtitle={id}>
        {detailQuery.isLoading && <div className="text-xs text-terminal-muted">{t("Loading experiment...")}</div>}
        {detailQuery.isError && <div className="text-xs text-terminal-neg">{t("Failed to load experiment.")}</div>}
        {detailQuery.data && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.2fr_1fr] text-xs">
            <div className="space-y-2 rounded border border-terminal-border/50 p-2">
              <div className="text-sm font-semibold">{detailQuery.data.name}</div>
              <div className="text-terminal-muted">{detailQuery.data.description || t("No description")}</div>
              <div>{t("Model:")} <span className="text-terminal-accent">{detailQuery.data.model_key}</span></div>
              <div>{t("Date range:")} {detailQuery.data.start_date} {"->"} {detailQuery.data.end_date}</div>
              <div className="flex flex-wrap gap-1">{detailQuery.data.tags.map((tag) => <span className="rounded border border-terminal-border px-1 py-0.5" key={tag}>{tag}</span>)}</div>
              <div className="flex gap-2">
                <button className="rounded border border-terminal-accent bg-terminal-accent/10 px-3 py-1 text-terminal-accent" onClick={() => runMutation.mutate()} disabled={runMutation.isPending}>
                  {runMutation.isPending ? t("Running...") : t("Run")}
                </button>
                {newestRunId && <Link className="rounded border border-terminal-border px-3 py-1" to={`/backtesting/model-lab/runs/${newestRunId}`}>{t("Open Latest Report")}</Link>}
              </div>
            </div>
            <div className="space-y-2 rounded border border-terminal-border/50 p-2">
              <div className="font-semibold">{t("Runs")}</div>
              {(detailQuery.data.runs || []).map((run) => (
                <div className="flex items-center justify-between rounded border border-terminal-border/40 p-1" key={run.id}>
                  <div>
                    <div>{run.id}</div>
                    <div className="text-terminal-muted">{runStatusLabel(run.status, t)}</div>
                  </div>
                  <div className="flex gap-1">
                    {isCompletedStatus(run.status) && (
                      <button type="button" className="rounded border border-terminal-border px-2 py-1" onClick={() => openTearSheet(run.id)}>{t("Tear-sheet")}</button>
                    )}
                    <Link className="rounded border border-terminal-border px-2 py-1" to={`/backtesting/model-lab/runs/${run.id}`}>{t("Report")}</Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </TerminalPanel>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <TerminalPanel title={t("Walk-Forward")} subtitle={t("Robustness validation")}>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label>{t("Train days")}
              <input type="number" className="mt-1 w-full rounded border border-terminal-border bg-terminal-bg px-2 py-1" value={wfTrain} onChange={(e) => setWfTrain(Number(e.target.value))} />
            </label>
            <label>{t("Test days")}
              <input type="number" className="mt-1 w-full rounded border border-terminal-border bg-terminal-bg px-2 py-1" value={wfTest} onChange={(e) => setWfTest(Number(e.target.value))} />
            </label>
          </div>
          <button className="mt-2 rounded border border-terminal-accent bg-terminal-accent/10 px-3 py-1 text-xs text-terminal-accent" onClick={() => runWalkForwardMutation.mutate()}>
            {t("Run Walk-Forward")}
          </button>
        </TerminalPanel>

        <TerminalPanel title={t("Parameter Sweep")} subtitle={t("Bounded grid search")}>
          <textarea className="h-20 w-full rounded border border-terminal-border bg-terminal-bg px-2 py-1 font-mono text-[11px]" value={sweepGrid} onChange={(e) => setSweepGrid(e.target.value)} />
          <label className="mt-2 block text-xs">{t("Max combinations")}
            <input type="number" className="mt-1 w-full rounded border border-terminal-border bg-terminal-bg px-2 py-1" value={sweepMax} onChange={(e) => setSweepMax(Number(e.target.value))} />
          </label>
          <button className="mt-2 rounded border border-terminal-accent bg-terminal-accent/10 px-3 py-1 text-xs text-terminal-accent" onClick={() => runSweepMutation.mutate()}>
            {t("Run Sweep")}
          </button>
        </TerminalPanel>
      </div>

      <TerminalPanel title={t("Robustness Output")} subtitle={t("Walk-forward + sweep results")}>
        <div className="bg-terminal-bg p-2">
          {runWalkForwardMutation.isPending || runSweepMutation.isPending ? (
            <div className="text-[11px] text-terminal-muted">{t("Running...")}</div>
          ) : (
            <RobustnessOutput result={robustnessOutput} t={t} />
          )}
        </div>
      </TerminalPanel>
    </div>
  );
}
