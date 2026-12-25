import type { ReactNode } from "react";

import { TerminalPanel } from "../../terminal/TerminalPanel";
import { useT } from "../../../i18n";

export type PanelId =
  | "equity"
  | "drawdown"
  | "monthly"
  | "distribution"
  | "rolling"
  | "trades"
  | "chart"
  | "compare"
  | "surface3d"
  | "terrain3d"
  | "regime3d"
  | "robustness"
  | "sweep";

export type PanelRendererMap = Record<PanelId, () => JSX.Element>;

export const PANEL_LABELS: Record<PanelId, string> = {
  equity: "Equity Curve",
  drawdown: "Drawdown",
  monthly: "Monthly Heatmap",
  distribution: "Return Distribution",
  rolling: "Rolling Metrics",
  trades: "Trade Analysis",
  chart: "Price Chart",
  compare: "Strategy Compare",
  surface3d: "3D Surface",
  terrain3d: "3D Drawdown Terrain",
  regime3d: "3D Regime Efficacy",
  robustness: "Backtest Robustness",
  sweep: "Parameter Sweep",
};

function PanelFrame({ id, children }: { id: PanelId; children: ReactNode }) {
  const t = useT();
  return (
    <TerminalPanel title={t(PANEL_LABELS[id])} subtitle={t("Pro Workspace Panel")}>
      {children}
    </TerminalPanel>
  );
}

export function renderPanel(id: PanelId, renderers: PanelRendererMap): JSX.Element {
  return <PanelFrame id={id}>{renderers[id]()}</PanelFrame>;
}
