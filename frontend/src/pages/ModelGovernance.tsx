import { useState } from "react";

import { compareGovernanceRuns, promoteGovernanceModel, registerGovernanceRun } from "../api/client";
import { useT } from "../i18n";
import { extractApiErrorMessage } from "../api/base";

export function ModelGovernancePage() {
  const t = useT();
  const [runId, setRunId] = useState("");
  const [dataVersionId, setDataVersionId] = useState("");
  const [codeHash, setCodeHash] = useState("");
  const [compareIds, setCompareIds] = useState("");
  const [compareRows, setCompareRows] = useState<Array<Record<string, unknown>>>([]);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Every action reports its outcome; a failed request never becomes an unhandled rejection.
  const runAction = async (action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ tone: "ok", text });
    } catch (error) {
      setMessage({ tone: "error", text: t(extractApiErrorMessage(error, t("Request failed."))) });
    } finally {
      setBusy(false);
    }
  };
  const requireRunId = (): string | null => {
    const id = runId.trim();
    if (!id) setMessage({ tone: "error", text: t("Enter a run ID first.") });
    return id || null;
  };

  return (
    <div className="space-y-3 p-4">
      <div className="rounded border border-terminal-border bg-terminal-panel p-3">
        <div className="mb-2 text-sm font-semibold text-terminal-accent">{t("Model Governance")}</div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <input className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs" placeholder={t("Run ID")} value={runId} onChange={(e) => setRunId(e.target.value)} />
          <input className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs" placeholder={t("Data Version ID")} value={dataVersionId} onChange={(e) => setDataVersionId(e.target.value)} />
          <input className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs" placeholder={t("Code Hash")} value={codeHash} onChange={(e) => setCodeHash(e.target.value)} />
          <button
            className="rounded border border-terminal-border px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => {
              const id = requireRunId();
              if (!id) return;
              void runAction(async () => {
                await registerGovernanceRun({ run_id: id, data_version_id: dataVersionId || undefined, code_hash: codeHash || undefined, execution_profile: {} });
                return t("Run governance metadata updated");
              });
            }}
          >
            {t("Register Run Meta")}
          </button>
        </div>
      </div>

      <div className="rounded border border-terminal-border bg-terminal-panel p-3">
        <div className="mb-2 text-xs font-semibold">{t("Compare Runs")}</div>
        <div className="flex gap-2">
          <input className="flex-1 rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs" placeholder="run1,run2,run3" value={compareIds} onChange={(e) => setCompareIds(e.target.value)} />
          <button
            className="rounded border border-terminal-border px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => {
              const ids = compareIds.split(",").map((x) => x.trim()).filter(Boolean);
              if (!ids.length) {
                setMessage({ tone: "error", text: t("Enter one or more run IDs to compare.") });
                return;
              }
              void runAction(async () => {
                const rows = await compareGovernanceRuns(ids);
                setCompareRows(rows);
                return rows.length ? null : t("No matching runs found.");
              });
            }}
          >
            {t("Compare")}
          </button>
        </div>
        <div className="mt-2 space-y-1 text-xs">
          {compareRows.map((r) => (
            <div key={String(r.id)}>
              {String(r.id)} | DV={String(r.data_version_id || "-")} | hash={String(r.code_hash || "-")} | status={String(r.status || "-")}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded border border-terminal-border bg-terminal-panel p-3">
        <button
          className="rounded border border-terminal-accent px-2 py-1 text-xs text-terminal-accent"
          disabled={busy}
          onClick={() => {
            const id = requireRunId();
            if (!id) return;
            void runAction(async () => {
              await promoteGovernanceModel({ registry_name: "default-model", run_id: id, stage: "staging" });
              return t("Model promoted");
            });
          }}
        >
          {t("Promote To Staging")}
        </button>
        {message && (
          <div
            role={message.tone === "error" ? "alert" : "status"}
            className={`mt-2 text-xs ${message.tone === "error" ? "text-terminal-neg" : "text-terminal-muted"}`}
            data-testid="governance-message"
          >
            {message.text}
          </div>
        )}
      </div>
    </div>
  );
}
