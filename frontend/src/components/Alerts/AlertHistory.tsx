import type { AlertTriggerEvent } from "../../types";
import { useT } from "../../i18n";
import { formatDateTime as fmtDateTime } from "../../i18n/format";

type Props = {
  history: AlertTriggerEvent[];
};

export function AlertHistory({ history }: Props) {
  const t = useT();
  return (
    <div className="space-y-2 rounded border border-terminal-border bg-terminal-panel p-3">
      <div className="text-sm font-semibold text-terminal-accent">{t("Triggered History")}</div>
      {history.length === 0 ? (
        <div className="text-xs text-terminal-muted">{t("No triggered alerts yet.")}</div>
      ) : (
        <div className="space-y-1">
          {history.map((row) => (
            <div key={row.id} className="rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs">
              <div className="font-medium text-terminal-text">{row.symbol}</div>
              <div className="text-terminal-muted">
                [{row.source || "manual"}:{row.event_type || "triggered"}] {row.condition_type} | {t("value:")} {row.triggered_value ?? "-"} | {fmtDateTime(new Date(row.triggered_at))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
