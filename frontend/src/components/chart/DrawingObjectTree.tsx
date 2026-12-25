import type { DrawingLayerMove, NormalizedChartDrawing } from "../../shared/chart/drawingEngine";
import { useT } from "../../i18n";

type Props = {
  drawings: NormalizedChartDrawing[];
  selectedDrawingId: string | null;
  onSelect: (drawingId: string) => void;
  onToggleVisibility: (drawingId: string) => void;
  onToggleLocked: (drawingId: string) => void;
  onMoveLayer: (drawingId: string, direction: DrawingLayerMove) => void;
  onCreateAlert?: (drawingId: string) => void;
  alertableDrawingIds?: string[];
};

export function DrawingObjectTree({
  drawings,
  selectedDrawingId,
  onSelect,
  onToggleVisibility,
  onToggleLocked,
  onMoveLayer,
  onCreateAlert,
  alertableDrawingIds = [],
}: Props) {
  const t = useT();
  const ordered = drawings.slice().sort((left, right) => right.order - left.order);

  return (
    <div className="space-y-2" data-testid="drawing-object-tree">
      {ordered.length ? (
        ordered.map((drawing) => {
          const selected = drawing.id === selectedDrawingId;
          const canCreateAlert = alertableDrawingIds.includes(drawing.id);
          const label = t(drawing.tool.label);
          return (
            <div
              key={drawing.id}
              className={`rounded border px-2 py-2 text-[11px] ${
                selected ? "border-terminal-accent bg-terminal-accent/10" : "border-terminal-border bg-terminal-bg/60"
              }`}
              data-testid={`drawing-object-${drawing.id}`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-terminal-text"
                  onClick={() => onSelect(drawing.id)}
                >
                  {label}
                </button>
                <span className="text-[10px] uppercase tracking-[0.18em] text-terminal-muted">
                  {t(drawing.tool.family)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                <button
                  type="button"
                  className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted"
                  onClick={() => onToggleVisibility(drawing.id)}
                  aria-label={drawing.visible ? t("Hide {label}", { label }) : t("Show {label}", { label })}
                >
                  {drawing.visible ? t("Hide") : t("Show")}
                </button>
                <button
                  type="button"
                  className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted"
                  onClick={() => onToggleLocked(drawing.id)}
                  aria-label={drawing.locked ? t("Unlock {label}", { label }) : t("Lock {label}", { label })}
                >
                  {drawing.locked ? t("Unlock") : t("Lock")}
                </button>
                <button
                  type="button"
                  className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted"
                  onClick={() => onMoveLayer(drawing.id, "front")}
                  aria-label={t("Bring {label} to front", { label })}
                >
                  {t("Top")}
                </button>
                <button
                  type="button"
                  className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted"
                  onClick={() => onMoveLayer(drawing.id, "forward")}
                  aria-label={t("Move {label} forward", { label })}
                >
                  {t("Up")}
                </button>
                <button
                  type="button"
                  className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted"
                  onClick={() => onMoveLayer(drawing.id, "backward")}
                  aria-label={t("Move {label} backward", { label })}
                >
                  {t("Down")}
                </button>
                <button
                  type="button"
                  className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted"
                  onClick={() => onMoveLayer(drawing.id, "back")}
                  aria-label={t("Send {label} to back", { label })}
                >
                  {t("Bottom")}
                </button>
                {onCreateAlert ? (
                  <button
                    type="button"
                    className="rounded border border-terminal-border px-1.5 py-0.5 text-terminal-muted disabled:opacity-40"
                    onClick={() => onCreateAlert(drawing.id)}
                    aria-label={t("Create alert from {label}", { label })}
                    data-testid={`drawing-alert-${drawing.id}`}
                    disabled={!canCreateAlert}
                  >
                    {t("Alert")}
                  </button>
                ) : null}
              </div>
            </div>
          );
        })
      ) : (
        <div className="rounded border border-dashed border-terminal-border px-2 py-3 text-[11px] text-terminal-muted">
          {t("No drawing objects yet.")}
        </div>
      )}
    </div>
  );
}
