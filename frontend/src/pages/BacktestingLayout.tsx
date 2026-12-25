import { Link, Outlet, useLocation } from "react-router-dom";

import { TerminalShell, useTerminalShellWorkspace } from "../components/layout/TerminalShell";
import { TerminalBadge } from "../components/terminal/TerminalBadge";
import { TerminalPanel } from "../components/terminal/TerminalPanel";
import { useStockStore } from "../store/stockStore";
import { useT } from "../i18n";

function BacktestingRightRail() {
  const location = useLocation();
  const { preset } = useTerminalShellWorkspace();
  const ticker = useStockStore((s) => s.ticker);
  const t = useT();

  const routeLabel = (() => {
    if (location.pathname.includes("/backtesting/model-lab/compare")) return "Model Lab Compare";
    if (location.pathname.includes("/backtesting/model-lab/experiments/")) return "Model Lab Experiment";
    if (location.pathname.includes("/backtesting/model-lab/runs/")) return "Model Lab Run Report";
    if (location.pathname.includes("/backtesting/model-lab")) return "Model Lab";
    if (location.pathname.includes("/backtesting/model-governance")) return "Model Governance";
    if (location.pathname.includes("/backtesting/algorithm-framework")) return "Algorithm Framework Lab";
    if (location.pathname.includes("/backtesting/portfolio-optimizer")) return "Portfolio Optimizer";
    return "Backtesting Console";
  })();

  return (
    <aside className="hidden xl:flex h-full w-72 shrink-0 flex-col border-l border-terminal-border bg-terminal-panel">
      <div className="border-b border-terminal-border px-3 py-2">
        <div className="ot-type-panel-title text-terminal-accent">{t("Quant Context")}</div>
        <div className="ot-type-panel-subtitle text-terminal-muted">{t(routeLabel)}</div>
      </div>
      <div className="flex-1 space-y-2 overflow-auto p-2">
        <TerminalPanel
          title={t("Workspace")}
          subtitle={t("Preset + Asset")}
          actions={<TerminalBadge variant="accent">{preset.toUpperCase()}</TerminalBadge>}
          bodyClassName="space-y-2"
        >
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-1">
              <div className="text-terminal-muted">{t("Symbol")}</div>
              <div>{(ticker || "RELIANCE").toUpperCase()}</div>
            </div>
            <div className="rounded border border-terminal-border bg-terminal-bg px-2 py-1">
              <div className="text-terminal-muted">{t("Mode")}</div>
              <div>{t("Research")}</div>
            </div>
          </div>
        </TerminalPanel>

        <TerminalPanel title={t("Quick Jump")} subtitle={t("Backtesting stack")} bodyClassName="space-y-1">
          <div className="grid grid-cols-1 gap-1">
            <Link to="/backtesting" className="rounded-sm border border-terminal-border px-2 py-1 ot-type-label text-terminal-muted hover:text-terminal-text">
              {t("Backtesting Console")}
            </Link>
            <Link to="/backtesting/model-lab" className="rounded-sm border border-terminal-border px-2 py-1 ot-type-label text-terminal-muted hover:text-terminal-text">
              {t("Model Lab")}
            </Link>
            <Link to="/backtesting/model-governance" className="rounded-sm border border-terminal-border px-2 py-1 ot-type-label text-terminal-muted hover:text-terminal-text">
              {t("Model Governance")}
            </Link>
            <Link to="/backtesting/algorithm-framework" className="rounded-sm border border-terminal-border px-2 py-1 ot-type-label text-terminal-muted hover:text-terminal-text">
              {t("Algorithm Framework")}
            </Link>
            <Link to="/backtesting/portfolio-optimizer" className="rounded-sm border border-terminal-border px-2 py-1 ot-type-label text-terminal-muted hover:text-terminal-text">
              {t("Portfolio Optimizer")}
            </Link>
          </div>
        </TerminalPanel>

        <TerminalPanel title={t("Quant Hints")} subtitle={t("Panel workflow")} bodyClassName="space-y-1 text-[11px] text-terminal-muted">
          <div>{t("Backtesting Mosaic now uses a split-pane foundation with keyboard/pointer resizing.")}</div>
          <div>{t("Panel chrome is standardized for future migration of report/workspace panels.")}</div>
          <div>{t("Use workspace presets to prepare role-based layouts (Quant / PM / Risk).")}</div>
        </TerminalPanel>
      </div>
    </aside>
  );
}

export function BacktestingLayout() {
  return (
    <TerminalShell
      workspacePresetStorageKey="ot:shell:backtesting:preset"
      rightRailStorageKey="ot:shell:backtesting:right-rail"
      rightRailContent={<BacktestingRightRail />}
    >
      <Outlet />
    </TerminalShell>
  );
}
