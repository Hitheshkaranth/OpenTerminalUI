import { useId } from "react";
import type { WatchlistView, WatchlistViewUpdate } from "../../store/watchlistViewStore";
import { useT } from "../../i18n";

type Props = {
  view: WatchlistView;
  onChange: (patch: WatchlistViewUpdate) => void;
  storageError?: string | null;
};

const controlClass = "min-h-8 rounded-sm border border-terminal-border bg-terminal-bg px-2 text-xs text-terminal-text focus-visible:outline focus-visible:outline-terminal-accent";

export function WatchlistViewSettings({ view, onChange, storageError }: Props) {
  const t = useT();
  const id = useId();
  return (
    <><details className="rounded-sm border border-terminal-border bg-terminal-panel text-xs text-terminal-text">
      <summary className="cursor-pointer px-3 py-2 font-medium focus-visible:outline focus-visible:outline-terminal-accent">{t("Table settings")} <span className="font-normal text-terminal-muted">· {view.preset === "price" ? t("Price focus") : view.preset === "liquidity" ? t("Price and volume") : t("Custom columns")}</span></summary>
      <div className="space-y-3 border-t border-terminal-border px-3 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor={`${id}-preset`} className="flex flex-col gap-1">{t("Column preset")}
            <select aria-label={t("Column preset")} id={`${id}-preset`} value={view.preset} onChange={(event) => onChange({ preset: event.target.value as WatchlistView["preset"] })} className={controlClass}>
              <option value="liquidity">{t("Price and volume")}</option>
              <option value="price">{t("Price focus")}</option>
              {view.preset === "custom" && <option value="custom">{t("Custom columns")}</option>}
            </select>
          </label>
          <label htmlFor={`${id}-density`} className="flex flex-col gap-1">{t("Row spacing")}
            <select aria-label={t("Row spacing")} id={`${id}-density`} value={view.density} onChange={(event) => onChange({ density: event.target.value as WatchlistView["density"] })} className={controlClass}>
              <option value="compact">{t("Compact")}</option>
              <option value="comfortable">{t("Comfortable")}</option>
            </select>
          </label>
        </div>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
          <legend className="mb-2 text-terminal-muted">{t("Visible columns")}</legend>
          {([["last", "Last price"], ["change", "Change %"], ["volume", "Volume"]] as const).map(([key, label]) => (
            <label key={key} className="inline-flex min-h-8 items-center gap-2"><input type="checkbox" checked={view.columns[key]} onChange={(event) => onChange({ columns: { [key]: event.target.checked } })} className="accent-terminal-accent" />{t(label)}</label>
          ))}
        </fieldset>
        <p className="text-terminal-muted">{t("Symbol and actions stay visible. Signed-in users save these preferences in this browser, without cross-device sync.")}</p>
      </div>
    </details>{storageError && <p role="status" className="mt-2 text-xs text-terminal-warn">{storageError}</p>}</>
  );
}
