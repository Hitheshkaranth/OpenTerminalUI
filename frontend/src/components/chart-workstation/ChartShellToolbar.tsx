import { useState, type KeyboardEvent } from "react";
import { LayoutSelector } from "./LayoutSelector";
import { TickerDropdown } from "./TickerDropdown";
import { TerminalBadge } from "../terminal/TerminalBadge";
import { TerminalButton } from "../terminal/TerminalButton";
import { TerminalDropdown } from "../terminal/TerminalDropdown";
import { TerminalInput } from "../terminal/TerminalInput";
import { WorkspaceSaveDialog } from "../chart/WorkspaceSaveDialog";
import type { ChartSlot, ChartSlotTimeframe, ChartSlotType, GridTemplate, SlotMarket } from "../../store/chartWorkstationStore";
import { useT } from "../../i18n";

const CONTROLS_OPEN_STORAGE_KEY = "ot:chart-shell-controls-open";

/** Detailed shell controls take ~450px; only open them by default when the viewport can still show the chart grid. */
function initialControlsOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = window.localStorage.getItem(CONTROLS_OPEN_STORAGE_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
    // storage unavailable: fall through to the viewport heuristic
  }
  return window.innerHeight >= 1300;
}

const TIMEFRAMES: ChartSlotTimeframe[] = ["1m", "5m", "15m", "1h", "1D", "1W", "1M"];
const CHART_TYPES: ChartSlotType[] = ["candle", "line", "area"];
const RANGE_PRESETS = [
  { id: "1D", label: "1D" },
  { id: "5D", label: "5D" },
  { id: "1W", label: "1W" },
  { id: "1M", label: "1M" },
  { id: "3M", label: "3M" },
  { id: "6M", label: "6M" },
  { id: "1Y", label: "1Y" },
  { id: "MAX", label: "MAX" },
] as const;
const LINK_DIMENSIONS = [
  { id: "symbol", short: "SYM" },
  { id: "interval", short: "INT" },
  { id: "crosshair", short: "XHAIR" },
  { id: "replay", short: "RPLY" },
  { id: "dateRange", short: "RNG" },
] as const;
const SHORTCUT_HINTS = [
  { combo: "Tab", label: "Next pane" },
  { combo: "Shift+Tab", label: "Previous pane" },
  { combo: "1-9", label: "Focus pane" },
  { combo: "Alt+1..7", label: "Set timeframe" },
  { combo: "I", label: "Indicators" },
  { combo: "D", label: "Draw" },
  { combo: "V", label: "Volume profile" },
  { combo: "R", label: "Replay" },
  { combo: "A", label: "Alerts" },
  { combo: "Ctrl/Cmd+/", label: "Full shortcut help" },
] as const;

type WorkspaceLinkGroup = "off" | "A" | "B" | "C";
type WorkspaceLinkDimension = (typeof LINK_DIMENSIONS)[number]["id"];
type WorkspaceLinkSettings = Record<WorkspaceLinkDimension, boolean>;
type CompareMode = "normalized" | "price";
type ComparePlacement = "active" | "linked" | "all";
type RangePresetId = (typeof RANGE_PRESETS)[number]["id"];
type QuotesConnectionState = string;
type BatchSource = "idle" | "batch" | "fallback";
type DrillRoute = "security" | "news" | "screener" | "compare" | "portfolio";

type WorkspaceTabSummary = {
  id: string;
  name: string;
};

type WorkspaceTemplateSummary = {
  id: string;
  name: string;
};

type WorkspaceSnapshotSummary = {
  id: string;
  label: string;
};

type Props = {
  dense: boolean;
  visiblePaneCount: number;
  totalPaneCount: number;
  hiddenPaneCount: number;
  activePaneIndex: number;
  activeSlot: ChartSlot | null;
  activeLinkGroup: WorkspaceLinkGroup;
  linkedSymbolCount: number;
  canAddVisibleSlot: boolean;
  compareInput: string;
  compareMode: CompareMode;
  comparePlacement: ComparePlacement;
  activeCompareSymbols: string[];
  activeRangePreset: RangePresetId;
  replayDateDraft: string;
  linkSettings: WorkspaceLinkSettings;
  isMaximized: boolean;
  hasSavedDefault: boolean;
  persistenceBoundaryNote: string;
  workspaceTabs: WorkspaceTabSummary[];
  activeWorkspaceTabId: string | null;
  templates: WorkspaceTemplateSummary[];
  templatesLoading: boolean;
  selectedTemplateId: string;
  templateDraftName: string;
  snapshots: WorkspaceSnapshotSummary[];
  selectedSnapshotId: string;
  quotesConnectionState: QuotesConnectionState;
  chartBatchSource: BatchSource;
  batchLoadingAny: boolean;
  gridTemplate: GridTemplate;
  onSwitchWorkspaceTab: (tabId: string) => void;
  onAddWorkspaceTab: () => void;
  onRemoveWorkspaceTab: (tabId: string) => void;
  onLayoutChange: (template: GridTemplate) => void;
  onAddPane: () => void;
  onApplyMultiTimeframePreset: () => void;
  onApplyCustomSplit: () => void;
  onTickerChange: (ticker: string, market: SlotMarket, companyName?: string | null) => void;
  onTimeframeChange: (timeframe: ChartSlotTimeframe) => void;
  onChartTypeChange: (chartType: ChartSlotType) => void;
  onLinkGroupChange: (group: WorkspaceLinkGroup) => void;
  onSetLinkDimension: (dimension: WorkspaceLinkDimension, enabled: boolean) => void;
  onSetCompareInput: (value: string) => void;
  onSetCompareMode: (mode: CompareMode) => void;
  onSetComparePlacement: (placement: ComparePlacement) => void;
  onAddCompareSymbol: () => void;
  onRemoveCompareSymbol: (symbol: string) => void;
  onOpenAlerts: () => void;
  onToggleReplay: () => void;
  onReplayStepBack: () => void;
  onReplayStepForward: () => void;
  onReplayPrevSession: () => void;
  onReplayNextSession: () => void;
  onSetReplayDateDraft: (value: string) => void;
  onCommitReplayDate: () => void;
  onSetRangePreset: (presetId: RangePresetId) => void;
  onToggleMaximize: () => void;
  onSaveWorkspaceDefault: () => void;
  onRestoreWorkspaceDefault: () => void;
  onSaveWorkspaceSnapshot: () => void;
  onSetSelectedSnapshotId: (value: string) => void;
  onApplySelectedSnapshot: () => void;
  onOpenSnapshotInNewTab: () => void;
  onCopyShareLink: () => void;
  onExportWorkspaceJson: () => void;
  onSetSelectedTemplateId: (value: string) => void;
  onApplySelectedTemplate: () => void;
  onOpenTemplateInNewTab: () => void;
  onSetTemplateDraftName: (value: string) => void;
  onSaveCurrentTemplate: () => void | Promise<void>;
  onDrillInto: (route: DrillRoute) => void;
};

function connectionBadgeVariant(state: QuotesConnectionState): "success" | "info" | "danger" {
  if (state === "connected") return "success";
  if (state === "connecting") return "info";
  return "danger";
}

function sourceBadgeVariant(source: BatchSource): "success" | "warn" {
  return source === "batch" ? "success" : "warn";
}

function actionVariant(active: boolean): "accent" | "ghost" {
  return active ? "accent" : "ghost";
}

function chartTypeLabel(chartType: ChartSlotType) {
  return chartType === "candle" ? "Candles" : chartType === "line" ? "Line" : "Area";
}

function comparePlacementLabel(placement: ComparePlacement) {
  if (placement === "linked") return "Linked Panes";
  if (placement === "all") return "All Visible";
  return "Active Pane";
}

function handleEnter(event: KeyboardEvent<HTMLInputElement>, onCommit: () => void) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  onCommit();
}

function LinkMatrix({
  linkSettings,
  onSetLinkDimension,
}: {
  linkSettings: WorkspaceLinkSettings;
  onSetLinkDimension: Props["onSetLinkDimension"];
}) {
  const t = useT();
  return (
    <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-5" data-testid="chart-shell-link-matrix">
      {LINK_DIMENSIONS.map((dimension) => (
        <TerminalButton
          key={dimension.id}
          type="button"
          size="sm"
          variant={actionVariant(linkSettings[dimension.id])}
          className="justify-start px-2"
          onClick={() => onSetLinkDimension(dimension.id, !linkSettings[dimension.id])}
        >
          {dimension.short} {linkSettings[dimension.id] ? t("On") : t("Local")}
        </TerminalButton>
      ))}
    </div>
  );
}

function ReplayNavControls({
  replayScopeLabel,
  replayDateDraft,
  testIdPrefix,
  onToggleReplay,
  onReplayStepBack,
  onReplayStepForward,
  onReplayPrevSession,
  onReplayNextSession,
  onSetReplayDateDraft,
  onCommitReplayDate,
}: {
  replayScopeLabel: string;
  replayDateDraft: string;
  testIdPrefix?: string;
  onToggleReplay: Props["onToggleReplay"];
  onReplayStepBack: Props["onReplayStepBack"];
  onReplayStepForward: Props["onReplayStepForward"];
  onReplayPrevSession: Props["onReplayPrevSession"];
  onReplayNextSession: Props["onReplayNextSession"];
  onSetReplayDateDraft: Props["onSetReplayDateDraft"];
  onCommitReplayDate: Props["onCommitReplayDate"];
}) {
  const t = useT();
  return (
    <div className="grid gap-2" data-testid="chart-shell-replay-controls">
      <div className="flex flex-wrap gap-1">
        <TerminalButton
          type="button"
          size="sm"
          variant="ghost"
          className="px-2"
          onClick={onToggleReplay}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-toggle` : undefined}
        >
          {replayScopeLabel}
        </TerminalButton>
        <TerminalButton
          type="button"
          size="sm"
          variant="ghost"
          className="px-2"
          onClick={onReplayStepBack}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-step-back` : undefined}
        >
          {t("Step -")}
        </TerminalButton>
        <TerminalButton
          type="button"
          size="sm"
          variant="ghost"
          className="px-2"
          onClick={onReplayStepForward}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-step-forward` : undefined}
        >
          {t("Step +")}
        </TerminalButton>
        <TerminalButton
          type="button"
          size="sm"
          variant="ghost"
          className="px-2"
          onClick={onReplayPrevSession}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-prev-session` : undefined}
        >
          {t("Prev Session")}
        </TerminalButton>
        <TerminalButton
          type="button"
          size="sm"
          variant="ghost"
          className="px-2"
          onClick={onReplayNextSession}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-next-session` : undefined}
        >
          {t("Next Session")}
        </TerminalButton>
      </div>
      <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
        <TerminalInput
          type="date"
          size="sm"
          value={replayDateDraft}
          onChange={(event) => onSetReplayDateDraft(event.target.value)}
          onKeyDown={(event) => handleEnter(event, onCommitReplayDate)}
          aria-label={t("Replay go to date")}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-date` : undefined}
        />
        <TerminalButton
          type="button"
          size="sm"
          variant="default"
          disabled={!replayDateDraft}
          onClick={onCommitReplayDate}
          data-testid={testIdPrefix ? `${testIdPrefix}-replay-go-date` : undefined}
        >
          {t("Go To Date")}
        </TerminalButton>
      </div>
    </div>
  );
}

export function ChartShellToolbar({
  dense,
  visiblePaneCount,
  totalPaneCount,
  hiddenPaneCount,
  activePaneIndex,
  activeSlot,
  activeLinkGroup,
  linkedSymbolCount,
  canAddVisibleSlot,
  compareInput,
  compareMode,
  comparePlacement,
  activeCompareSymbols,
  activeRangePreset,
  replayDateDraft,
  linkSettings,
  isMaximized,
  hasSavedDefault,
  persistenceBoundaryNote,
  workspaceTabs,
  activeWorkspaceTabId,
  templates,
  templatesLoading,
  selectedTemplateId,
  templateDraftName,
  snapshots,
  selectedSnapshotId,
  quotesConnectionState,
  chartBatchSource,
  batchLoadingAny,
  gridTemplate,
  onSwitchWorkspaceTab,
  onAddWorkspaceTab,
  onRemoveWorkspaceTab,
  onLayoutChange,
  onAddPane,
  onApplyMultiTimeframePreset,
  onApplyCustomSplit,
  onTickerChange,
  onTimeframeChange,
  onChartTypeChange,
  onLinkGroupChange,
  onSetLinkDimension,
  onSetCompareInput,
  onSetCompareMode,
  onSetComparePlacement,
  onAddCompareSymbol,
  onRemoveCompareSymbol,
  onOpenAlerts,
  onToggleReplay,
  onReplayStepBack,
  onReplayStepForward,
  onReplayPrevSession,
  onReplayNextSession,
  onSetReplayDateDraft,
  onCommitReplayDate,
  onSetRangePreset,
  onToggleMaximize,
  onSaveWorkspaceDefault,
  onRestoreWorkspaceDefault,
  onSaveWorkspaceSnapshot,
  onSetSelectedSnapshotId,
  onApplySelectedSnapshot,
  onOpenSnapshotInNewTab,
  onCopyShareLink,
  onExportWorkspaceJson,
  onSetSelectedTemplateId,
  onApplySelectedTemplate,
  onOpenTemplateInNewTab,
  onSetTemplateDraftName,
  onSaveCurrentTemplate,
  onDrillInto,
}: Props) {
  const t = useT();
  const [controlsOpen, setControlsOpen] = useState(initialControlsOpen);
  const toggleControls = () => {
    setControlsOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(CONTROLS_OPEN_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage failures; the toggle still works for this session
      }
      return next;
    });
  };
  const activeTicker = activeSlot?.ticker?.toUpperCase() ?? null;
  const paneLabel = activePaneIndex > 0 ? t("Pane {index}", { index: activePaneIndex }) : t("No active pane");
  const focusSummary = activeSlot
    ? `${activeSlot.timeframe} ${t(chartTypeLabel(activeSlot.chartType))}`
    : t("Select a pane to drive shell actions");
  const replayScopeLabel = linkSettings.replay && activeLinkGroup !== "off" ? t("Replay Link {group}", { group: activeLinkGroup }) : t("Replay Active");
  const rangeScopeLabel = linkSettings.dateRange && activeLinkGroup !== "off" ? t("Range Link {group}", { group: activeLinkGroup }) : t("Range Active");

  return (
    <div
      className="rounded border border-terminal-border bg-terminal-bg/40 p-3"
      data-density={dense ? "dense" : "comfortable"}
      data-testid="chart-shell-toolbar"
    >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.22em] text-terminal-muted">{t("Chart Shell")}</span>
              <TerminalBadge variant="accent">{paneLabel}</TerminalBadge>
              <TerminalBadge variant="info">{focusSummary}</TerminalBadge>
              <TerminalBadge variant={dense ? "warn" : "neutral"}>{dense ? t("Dense Desktop") : t("Comfort Layout")}</TerminalBadge>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1" data-testid="chart-shell-workspace-tabs">
              {workspaceTabs.map((tab) => (
                <div key={tab.id} className="inline-flex items-center rounded border border-terminal-border bg-terminal-bg/50">
                  <button
                    type="button"
                    className={`px-2 py-1 text-[10px] uppercase ${
                      tab.id === activeWorkspaceTabId
                        ? "bg-terminal-accent/15 text-terminal-accent"
                        : "text-terminal-muted hover:text-terminal-text"
                    }`}
                    onClick={() => onSwitchWorkspaceTab(tab.id)}
                    aria-pressed={tab.id === activeWorkspaceTabId}
                  >
                    {tab.name}
                  </button>
                  {workspaceTabs.length > 1 ? (
                    <button
                      type="button"
                      className="px-1 text-terminal-muted hover:text-terminal-neg"
                      onClick={() => onRemoveWorkspaceTab(tab.id)}
                      aria-label={t("Close {name}", { name: tab.name })}
                    >
                      x
                    </button>
                  ) : null}
                </div>
              ))}
              <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onAddWorkspaceTab}>
                {t("+ Tab")}
              </TerminalButton>
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            <TerminalBadge variant={connectionBadgeVariant(quotesConnectionState)} size="sm" dot className="font-bold">
              {t("DATA")}: {t(quotesConnectionState.toUpperCase())}
            </TerminalBadge>
            {batchLoadingAny ? (
              <TerminalBadge variant="live" size="sm" dot className="animate-pulse font-bold">
                {t("LOADING CHARTS")}
              </TerminalBadge>
            ) : null}
            {!batchLoadingAny && chartBatchSource !== "idle" ? (
              <TerminalBadge variant={sourceBadgeVariant(chartBatchSource)} size="sm" className="font-bold">
                {t("SOURCE")}: {t(chartBatchSource.toUpperCase())}
              </TerminalBadge>
            ) : null}
            <span className="text-[10px] font-bold uppercase text-terminal-muted">
              {t("{visible}/{total} panes", { visible: visiblePaneCount, total: totalPaneCount })}
            </span>
            {hiddenPaneCount > 0 ? (
              <TerminalBadge variant="info" size="sm" dot className="font-bold">
                {t("{count} hidden", { count: hiddenPaneCount })}
              </TerminalBadge>
            ) : null}
            <span data-testid="chart-shell-active-pane">
              <TerminalBadge variant={activeTicker ? "accent" : "neutral"} size="sm">
                {activeTicker ? `${paneLabel}: ${activeTicker}` : paneLabel}
              </TerminalBadge>
            </span>
            <TerminalButton
              type="button"
              size="sm"
              variant={controlsOpen ? "accent" : "ghost"}
              className="px-2"
              aria-expanded={controlsOpen}
              aria-controls="chart-shell-detail-controls"
              data-testid="chart-shell-controls-toggle"
              onClick={toggleControls}
            >
              {controlsOpen ? t("Hide Controls") : t("Show Controls")}
            </TerminalButton>
          </div>
        </div>
        <div className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <LayoutSelector current={gridTemplate} onChange={onLayoutChange} />
              {canAddVisibleSlot ? (
                <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onAddPane}>
                  {t("+ Add Pane")}
                </TerminalButton>
              ) : null}
              <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onApplyMultiTimeframePreset}>
                {t("4-TF Preset")}
              </TerminalButton>
              <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onApplyCustomSplit}>
                {t("Custom Split")}
              </TerminalButton>
              <TerminalButton type="button" size="sm" variant={isMaximized ? "accent" : "ghost"} className="px-2" disabled={!activeTicker} onClick={onToggleMaximize}>
                {isMaximized ? t("Restore Grid") : t("Maximize Active")}
              </TerminalButton>
            </div>
            <div className="text-[10px] leading-4 text-terminal-muted">
              {t("Layout stays available on mobile and desktop so pane-count changes don't depend on hidden controls.")}
            </div>
          </div>
        </div>
        <div
          id="chart-shell-detail-controls"
          className={controlsOpen ? "flex flex-col gap-3" : "hidden"}
          data-testid="chart-shell-detail-controls"
          data-open={controlsOpen ? "true" : "false"}
        >
        <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]" data-testid="chart-shell-shortcuts">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="ot-type-label text-terminal-muted">{t("Keyboard Workflows")}</div>
            <span className="text-[10px] text-terminal-muted">
              {t("Focus a pane with `1-9` or click a chart before using pane-local shortcuts.")}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SHORTCUT_HINTS.map((shortcut) => (
              <span
                key={shortcut.combo}
                className="inline-flex items-center gap-1 rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-[10px]"
              >
                <span className="text-terminal-accent">{shortcut.combo}</span>
                <span className="text-terminal-text">{t(shortcut.label)}</span>
              </span>
            ))}
          </div>
        </section>
        <div className="grid gap-2 md:hidden" data-testid="chart-shell-mobile-layout">
          <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="ot-type-label text-terminal-muted">{t("Mobile Focus")}</div>
              <TerminalBadge variant={activeTicker ? "accent" : "neutral"} size="sm">
                {activeTicker || t("No focus")}
              </TerminalBadge>
            </div>
            <div className="mt-2 grid gap-2">
              <TickerDropdown
                value={activeSlot?.ticker ?? null}
                market={activeSlot?.market ?? "US"}
                onChange={onTickerChange}
                className="min-w-0"
                inputClassName="w-full"
                placeholder={activeTicker ? t("Rotate {symbol}", { symbol: activeTicker }) : t("Search active pane symbol")}
                inputTestId="chart-shell-symbol-input-mobile"
              />
              <div className="grid grid-cols-2 gap-2">
                <TerminalInput
                  as="select"
                  size="sm"
                  value={activeSlot?.timeframe ?? "1D"}
                  onChange={(event) => onTimeframeChange(event.target.value as ChartSlotTimeframe)}
                  aria-label={t("Mobile chart timeframe")}
                >
                  {TIMEFRAMES.map((timeframe) => (
                    <option key={timeframe} value={timeframe}>
                      {timeframe}
                    </option>
                  ))}
                </TerminalInput>
                <TerminalInput
                  as="select"
                  size="sm"
                  value={activeSlot?.chartType ?? "candle"}
                  onChange={(event) => onChartTypeChange(event.target.value as ChartSlotType)}
                  aria-label={t("Mobile chart type")}
                >
                  {CHART_TYPES.map((chartType) => (
                    <option key={chartType} value={chartType}>
                      {t(chartTypeLabel(chartType))}
                    </option>
                  ))}
                </TerminalInput>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <TerminalInput
                  as="select"
                  size="sm"
                  value={activeLinkGroup}
                  onChange={(event) => onLinkGroupChange(event.target.value as WorkspaceLinkGroup)}
                  aria-label={t("Mobile link group")}
                >
                  <option value="off">{t("Link Off")}</option>
                  <option value="A">{t("Link {group}", { group: "A" })}</option>
                  <option value="B">{t("Link {group}", { group: "B" })}</option>
                  <option value="C">{t("Link {group}", { group: "C" })}</option>
                </TerminalInput>
                <TerminalInput
                  as="select"
                  size="sm"
                  value={activeRangePreset}
                  onChange={(event) => onSetRangePreset(event.target.value as RangePresetId)}
                  aria-label={t("Mobile date range preset")}
                >
                  {RANGE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {t(preset.label)}
                    </option>
                  ))}
                </TerminalInput>
              </div>
              <LinkMatrix linkSettings={linkSettings} onSetLinkDimension={onSetLinkDimension} />
              <div className="text-[10px] text-terminal-muted">
                {replayScopeLabel}. {rangeScopeLabel}.
              </div>
            </div>
          </section>

          <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="ot-type-label text-terminal-muted">{t("Compare + Layout")}</div>
              <TerminalBadge variant="neutral" size="sm">{t("{count} linked", { count: linkedSymbolCount })}</TerminalBadge>
            </div>
            <div className="mt-2 grid gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <TerminalButton type="button" size="sm" variant={actionVariant(compareMode === "normalized")} className="px-2" onClick={() => onSetCompareMode("normalized")}>
                  {t("Perf %")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant={actionVariant(compareMode === "price")} className="px-2" onClick={() => onSetCompareMode("price")}>
                  {t("Price")}
                </TerminalButton>
                <TerminalInput
                  as="select"
                  size="sm"
                  value={comparePlacement}
                  onChange={(event) => onSetComparePlacement(event.target.value as ComparePlacement)}
                  aria-label={t("Mobile compare placement")}
                >
                  <option value="active">{t("Active Pane")}</option>
                  <option value="linked">{t("Linked Panes")}</option>
                  <option value="all">{t("All Visible")}</option>
                </TerminalInput>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <TerminalInput
                  size="sm"
                  value={compareInput}
                  data-testid="chart-shell-compare-input-mobile"
                  placeholder={activeTicker ? t("Add compare for {symbol}", { symbol: activeTicker }) : t("Select a pane first")}
                  disabled={!activeTicker}
                  onChange={(event) => onSetCompareInput(event.target.value)}
                  onKeyDown={(event) => handleEnter(event, onAddCompareSymbol)}
                />
                <TerminalButton type="button" size="sm" variant="default" disabled={!compareInput.trim() || !activeTicker} onClick={onAddCompareSymbol}>
                  {t("Add")}
                </TerminalButton>
              </div>
              <ReplayNavControls
                replayScopeLabel={replayScopeLabel}
                replayDateDraft={replayDateDraft}
                onToggleReplay={onToggleReplay}
                onReplayStepBack={onReplayStepBack}
                onReplayStepForward={onReplayStepForward}
                onReplayPrevSession={onReplayPrevSession}
                onReplayNextSession={onReplayNextSession}
                onSetReplayDateDraft={onSetReplayDateDraft}
                onCommitReplayDate={onCommitReplayDate}
              />
              <div className="grid grid-cols-2 gap-2">
                <TerminalButton type="button" size="sm" variant="default" disabled={!activeTicker} onClick={onOpenAlerts}>
                  {t("Alerts")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant={isMaximized ? "accent" : "ghost"} disabled={!activeTicker} onClick={onToggleMaximize}>
                  {isMaximized ? t("Restore Grid") : t("Maximize")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" disabled={!hasSavedDefault} onClick={onRestoreWorkspaceDefault}>
                  {t("Load Default")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" onClick={onSaveWorkspaceSnapshot}>
                  {t("Snapshot")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" onClick={onCopyShareLink}>
                  {t("Share Link")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" onClick={onExportWorkspaceJson}>
                  {t("Export JSON")}
                </TerminalButton>
              </div>
            </div>
          </section>
        </div>
        <div className="hidden gap-2 md:grid xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,1.1fr)] [&>section]:min-w-0 [&_.grid]:min-w-0">
          <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="ot-type-label text-terminal-muted">{t("Focus")}</div>
              <TerminalBadge variant={activeTicker ? "accent" : "neutral"} size="sm">
                {activeTicker || t("No focus")}
              </TerminalBadge>
            </div>
            <div className="mt-2 grid gap-2">
              <TickerDropdown
                value={activeSlot?.ticker ?? null}
                market={activeSlot?.market ?? "US"}
                onChange={onTickerChange}
                className="min-w-0"
                inputClassName="w-full min-h-8"
                placeholder={activeTicker ? t("Rotate {symbol}", { symbol: activeTicker }) : t("Search active pane symbol")}
                inputTestId="chart-shell-symbol-input-desktop"
              />
              <div className="flex flex-wrap items-center gap-2">
                <TerminalBadge variant="neutral" size="sm">{paneLabel}</TerminalBadge>
                {activeSlot ? <TerminalBadge variant="neutral" size="sm">{activeSlot.market}</TerminalBadge> : null}
                <TerminalBadge variant={activeLinkGroup === "off" ? "neutral" : "accent"} size="sm">
                  {activeLinkGroup === "off" ? t("Unlinked") : t("Link {group}", { group: activeLinkGroup })}
                </TerminalBadge>
              </div>
              <div className="grid gap-2 lg:grid-cols-[auto_minmax(0,1fr)]">
                <div data-testid="chart-shell-link-menu">
                  <TerminalDropdown
                    label={t("Link {group}", { group: activeLinkGroup === "off" ? t("OFF") : activeLinkGroup })}
                    aria-label={t("Change active pane link group")}
                    size="sm"
                    variant="ghost"
                    items={[
                      { id: "off", label: t("OFF"), badge: activeLinkGroup === "off" ? t("ACTIVE") : undefined },
                      { id: "A", label: "A", badge: activeLinkGroup === "A" ? t("ACTIVE") : undefined },
                      { id: "B", label: "B", badge: activeLinkGroup === "B" ? t("ACTIVE") : undefined },
                      { id: "C", label: "C", badge: activeLinkGroup === "C" ? t("ACTIVE") : undefined },
                    ]}
                    onSelect={(id) => {
                      if (id === "off" || id === "A" || id === "B" || id === "C") {
                        onLinkGroupChange(id);
                      }
                    }}
                  />
                </div>
                <div className="text-[10px] leading-4 text-terminal-muted">
                  {t("Active-pane context stays locked while you tab across the shell. Link policies make symbol, interval, crosshair, replay, and range behavior explicit instead of hidden behind one toggle.")}
                </div>
              </div>
              <LinkMatrix linkSettings={linkSettings} onSetLinkDimension={onSetLinkDimension} />
            </div>
          </section>

          <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="ot-type-label text-terminal-muted">{t("Chart")}</div>
              <span className="text-[10px] text-terminal-muted">{focusSummary}</span>
            </div>
            <div className="mt-2 grid gap-2">
              {dense ? (
                <div className="grid gap-2 md:grid-cols-2" data-testid="chart-shell-dense-selects">
                  <TerminalDropdown
                    label={activeSlot?.timeframe ?? "1D"}
                    aria-label={t("Change active pane timeframe")}
                    size="sm"
                    variant="ghost"
                    items={TIMEFRAMES.map((timeframe) => ({
                      id: timeframe,
                      label: timeframe,
                      badge: timeframe === activeSlot?.timeframe ? t("ACTIVE") : undefined,
                    }))}
                    onSelect={(id) => onTimeframeChange(id as ChartSlotTimeframe)}
                  />
                  <TerminalDropdown
                    label={t(chartTypeLabel(activeSlot?.chartType ?? "candle"))}
                    aria-label={t("Change active pane chart type")}
                    size="sm"
                    variant="ghost"
                    items={CHART_TYPES.map((chartType) => ({
                      id: chartType,
                      label: t(chartTypeLabel(chartType)),
                      badge: chartType === activeSlot?.chartType ? t("ACTIVE") : undefined,
                    }))}
                    onSelect={(id) => onChartTypeChange(id as ChartSlotType)}
                  />
                </div>
              ) : (
                <div className="grid gap-2" data-testid="chart-shell-timeframe-buttons">
                  <div className="flex flex-wrap gap-1">
                    {TIMEFRAMES.map((timeframe) => (
                      <TerminalButton
                        key={timeframe}
                        type="button"
                        size="sm"
                        variant={actionVariant(activeSlot?.timeframe === timeframe)}
                        className="px-2"
                        onClick={() => onTimeframeChange(timeframe)}
                      >
                        {timeframe}
                      </TerminalButton>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {CHART_TYPES.map((chartType) => (
                      <TerminalButton
                        key={chartType}
                        type="button"
                        size="sm"
                        variant={actionVariant(activeSlot?.chartType === chartType)}
                        className="px-2"
                        onClick={() => onChartTypeChange(chartType)}
                      >
                        {t(chartTypeLabel(chartType))}
                      </TerminalButton>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
                <TerminalInput
                  as="select"
                  size="sm"
                  value={activeRangePreset}
                  onChange={(event) => onSetRangePreset(event.target.value as RangePresetId)}
                  aria-label={t("Active pane date range preset")}
                  data-testid="chart-shell-range-select"
                >
                  {RANGE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {t(preset.label)}
                    </option>
                  ))}
                </TerminalInput>
                <TerminalBadge variant={linkSettings.dateRange ? "accent" : "neutral"} size="sm">
                  {rangeScopeLabel}
                </TerminalBadge>
              </div>
              <div className="text-[10px] text-terminal-muted">
                {t("Range presets stay local until `RNG` is on. Interval sync is separately controlled through `INT`.")}
              </div>
            </div>
          </section>
          <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="ot-type-label text-terminal-muted">{t("Compare + Actions")}</div>
              <div className="inline-flex items-center gap-1">
                <TerminalButton type="button" size="sm" variant={actionVariant(compareMode === "normalized")} className="px-2" onClick={() => onSetCompareMode("normalized")}>
                  {t("Perf %")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant={actionVariant(compareMode === "price")} className="px-2" onClick={() => onSetCompareMode("price")}>
                  {t("Price")}
                </TerminalButton>
              </div>
            </div>
            <div className="mt-2 grid gap-2">
              <div className="flex flex-wrap gap-1" data-testid="chart-shell-compare-placement">
                <TerminalButton type="button" size="sm" variant={actionVariant(comparePlacement === "active")} className="px-2" onClick={() => onSetComparePlacement("active")}>
                  {t("Active Pane")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant={actionVariant(comparePlacement === "linked")} className="px-2" onClick={() => onSetComparePlacement("linked")}>
                  {t("Linked Panes")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant={actionVariant(comparePlacement === "all")} className="px-2" onClick={() => onSetComparePlacement("all")}>
                  {t("All Visible")}
                </TerminalButton>
              </div>
              <div className="text-[10px] text-terminal-muted">
                {t("{placement} using {mode}.", { placement: t(comparePlacementLabel(comparePlacement)), mode: compareMode === "normalized" ? t("performance normalization") : t("absolute price") })}
              </div>
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
                <TerminalInput
                  size="sm"
                  value={compareInput}
                  data-testid="chart-shell-compare-input-desktop"
                  placeholder={activeTicker ? t("Add compare symbol for {symbol}", { symbol: activeTicker }) : t("Select an active chart first")}
                  disabled={!activeTicker}
                  onChange={(event) => onSetCompareInput(event.target.value)}
                  onKeyDown={(event) => handleEnter(event, onAddCompareSymbol)}
                />
                <TerminalButton type="button" size="sm" variant="default" disabled={!compareInput.trim() || !activeTicker} onClick={onAddCompareSymbol}>
                  {t("Add")}
                </TerminalButton>
              </div>
              <div className="flex min-h-8 flex-wrap gap-1">
                {activeCompareSymbols.length ? activeCompareSymbols.map((symbol) => (
                  <button
                    key={symbol}
                    type="button"
                    className="inline-flex items-center gap-1 rounded border border-terminal-border px-2 py-1 text-[10px] text-terminal-text"
                    onClick={() => onRemoveCompareSymbol(symbol)}
                  >
                    {symbol}
                    <span className="text-terminal-muted">x</span>
                  </button>
                )) : (
                  <div className="text-[10px] text-terminal-muted">{t("Overlay up to three peers and choose which panes participate.")}</div>
                )}
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                <TerminalButton type="button" size="sm" variant="default" disabled={!activeTicker} onClick={onOpenAlerts}>
                  {t("Alert Center")}
                </TerminalButton>
                <div className="text-[10px] text-terminal-muted">
                  {t("Replay controls stay local unless `RPLY` is on for the active link group.")}
                </div>
              </div>
              <ReplayNavControls
                replayScopeLabel={replayScopeLabel}
                replayDateDraft={replayDateDraft}
                testIdPrefix="chart-shell"
                onToggleReplay={onToggleReplay}
                onReplayStepBack={onReplayStepBack}
                onReplayStepForward={onReplayStepForward}
                onReplayPrevSession={onReplayPrevSession}
                onReplayNextSession={onReplayNextSession}
                onSetReplayDateDraft={onSetReplayDateDraft}
                onCommitReplayDate={onCommitReplayDate}
              />
              <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
                <TerminalButton type="button" size="sm" variant="default" disabled={!activeTicker} onClick={() => onDrillInto("security")}>
                  {t("Security")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="default" disabled={!activeTicker} onClick={() => onDrillInto("news")}>
                  {t("News")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="default" disabled={!activeTicker} onClick={() => onDrillInto("screener")}>
                  {t("Screener")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="default" disabled={!activeTicker} onClick={() => onDrillInto("compare")}>
                  {t("Compare")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" disabled={!activeTicker} onClick={() => onDrillInto("portfolio")}>
                  {t("Portfolio")}
                </TerminalButton>
              </div>
            </div>
          </section>

          <section className="rounded border border-terminal-border bg-terminal-bg/50 p-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="ot-type-label text-terminal-muted">{t("Workspace")}</div>
              <span className="text-[10px] text-terminal-muted">{t("{layout} layout", { layout: `${gridTemplate.cols}x${gridTemplate.rows}` })}</span>
            </div>
            <div className="mt-2 grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onSaveWorkspaceDefault}>
                  {t("Save Default")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" className="px-2" disabled={!hasSavedDefault} onClick={onRestoreWorkspaceDefault}>
                  {t("Load Default")}
                </TerminalButton>
                <div className="w-full text-[10px] leading-4 text-terminal-muted">
                  {t("Defaults persist the active tab’s layout, link matrix, compare scope, and range choices for future workstation launches.")}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onSaveWorkspaceSnapshot}>
                  {t("Save Snapshot")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onCopyShareLink}>
                  {t("Copy Share Link")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" className="px-2" onClick={onExportWorkspaceJson}>
                  {t("Export JSON")}
                </TerminalButton>
                <div className="w-full text-[10px] leading-4 text-terminal-muted" data-testid="chart-shell-persistence-note">
                  {t(persistenceBoundaryNote)}
                </div>
              </div>
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                <TerminalInput
                  as="select"
                  size="sm"
                  value={selectedSnapshotId}
                  onChange={(event) => onSetSelectedSnapshotId(event.target.value)}
                  disabled={snapshots.length === 0}
                  data-testid="chart-shell-snapshot-select"
                >
                  <option value="">{snapshots.length ? t("Select saved snapshot") : t("No saved snapshots")}</option>
                  {snapshots.map((snapshot) => (
                    <option key={snapshot.id} value={snapshot.id}>
                      {snapshot.label}
                    </option>
                  ))}
                </TerminalInput>
                <TerminalButton type="button" size="sm" variant="default" disabled={!selectedSnapshotId} onClick={onApplySelectedSnapshot}>
                  {t("Load Snapshot")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" disabled={!selectedSnapshotId} onClick={onOpenSnapshotInNewTab}>
                  {t("Snapshot Tab")}
                </TerminalButton>
              </div>
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                <TerminalInput
                  as="select"
                  size="sm"
                  value={selectedTemplateId}
                  onChange={(event) => onSetSelectedTemplateId(event.target.value)}
                  disabled={templatesLoading || templates.length === 0}
                >
                  <option value="">{templatesLoading ? t("Loading templates...") : t("Select workstation template")}</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </TerminalInput>
                <TerminalButton type="button" size="sm" variant="default" disabled={!selectedTemplateId} onClick={onApplySelectedTemplate}>
                  {t("Apply")}
                </TerminalButton>
                <TerminalButton type="button" size="sm" variant="ghost" disabled={!selectedTemplateId} onClick={onOpenTemplateInNewTab}>
                  {t("New Tab")}
                </TerminalButton>
              </div>
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
                <TerminalInput
                  size="sm"
                  value={templateDraftName}
                  placeholder={t("Save current workstation as template")}
                  onChange={(event) => onSetTemplateDraftName(event.target.value)}
                  onKeyDown={(event) => handleEnter(event, () => {
                    void onSaveCurrentTemplate();
                  })}
                />
                <TerminalButton type="button" size="sm" variant="accent" onClick={() => void onSaveCurrentTemplate()}>
                  {t("Save Current")}
                </TerminalButton>
              </div>
            </div>
          </section>
        </div>
        </div>
      </div>
    </div>
  );
}
