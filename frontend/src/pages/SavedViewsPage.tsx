import { SavedViewsControl } from "../components/savedViews/SavedViewsControl";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { useT } from "../i18n";

export function SavedViewsPage() {
  const t = useT();
  return (
    <div className="space-y-3 p-4">
      <TerminalPanel title={t("Saved Views")} subtitle={t("Workspace snapshots")}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-terminal-muted">
            {t("Save and restore page filters, selected ticker, active tabs, chart layout, table state, and shell preset from supported workflow pages.")}
          </p>
          <SavedViewsControl pageLabel="Workspace" />
        </div>
      </TerminalPanel>
    </div>
  );
}
