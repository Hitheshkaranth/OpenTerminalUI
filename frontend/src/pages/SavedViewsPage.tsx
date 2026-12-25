import { useCallback, useEffect, useState } from "react";

import { listSavedViews, type SavedView } from "../api/client";
import { SavedViewsControl, SavedViewsList } from "../components/savedViews/SavedViewsControl";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { useT } from "../i18n";

export function SavedViewsPage() {
  const t = useT();
  // The hub lists views saved on every page (cockpit, screener, portfolio, ...), not just its own scope.
  const [views, setViews] = useState<SavedView[] | null>(null);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setViews(await listSavedViews());
      setError(false);
    } catch {
      setError(true);
      setViews([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="space-y-3 p-4">
      <TerminalPanel title={t("Saved Views")} subtitle={t("Workspace snapshots")}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-terminal-muted">
            {t("Save and restore page filters, selected ticker, active tabs, chart layout, table state, and shell preset from supported workflow pages.")}
          </p>
          <SavedViewsControl pageLabel="Workspace" allScopes onViewsChanged={() => void refresh()} />
        </div>
      </TerminalPanel>
      <TerminalPanel title={t("All saved views")} subtitle={t("{count} saved", { count: views?.length ?? 0 })}>
        {views == null ? (
          <div className="text-xs text-terminal-muted">{t("Loading...")}</div>
        ) : error ? (
          <div className="text-xs text-terminal-neg">{t("Could not load saved views.")}</div>
        ) : (
          <SavedViewsList views={views} onChanged={refresh} showScope />
        )}
      </TerminalPanel>
    </div>
  );
}
