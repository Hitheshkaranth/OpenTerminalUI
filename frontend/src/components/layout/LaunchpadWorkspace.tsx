import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Link2,
  Unlink2,
  Plus,
  Settings,
  X,
  GripVertical,
  LayoutGrid,
  Search,
} from "lucide-react";

import {
  setGroupSymbol,
  subscribeSymbolLinkMessages,
  type LinkGroup,
} from "../../contexts/SymbolLinkContext";
import { PanelBody, PanelFrame, PanelHeader } from "./PanelChrome";
import { SUPPORTED_LAUNCHPAD_PANEL_TYPES, type LaunchpadPanelType, useLaunchpad } from "./LaunchpadContext";
import { WorkspaceGroupEditor } from "./WorkspaceGroupEditor";
import { useWorkspaceContextStore } from "../../agent/workspaceContextStore";
import { LaunchpadGrid } from "./LaunchpadGrid";
import { useStockStore } from "../../store/stockStore";
import { useT } from "../../i18n";


function typeIconLabel(type: LaunchpadPanelType) {
  switch (type) {
    case "chart":
      return "CH";
    case "watchlist":
      return "WL";
    case "news-feed":
    case "news":
      return "NW";
    case "overview":
      return "OV";
    case "order-book":
      return "OB";
    case "screener":
    case "screener-results":
      return "SC";
    case "financials":
    case "fundamentals":
      return "FN";
    case "portfolio-allocation":
      return "AL";
    case "portfolio-performance":
      return "PF";
    case "risk-metrics":
      return "RM";
    case "market-pulse":
      return "MP";
    case "yield-curve":
      return "YC";
    case "economics":
      return "EC";
    case "greeks":
      return "GR";
    case "oi-chart":
      return "OI";
    case "peers":
      return "PR";
    case "ai-research":
      return "AI";
    case "option-chain":
      return "OC";
    case "watchlist-heatmap":
      return "HM";
    case "sector-rotation":
      return "RRG";
    case "hotkeys":
      return "HK";
    case "research-notes":
      return "NT";
    default:
      return "PN";
  }
}

function translateLayoutName(name: string, t: (text: string, vars?: Record<string, string | number>) => string): string {
  const match = /^(.+) Default$/.exec(name);
  if (match) return t("{label} Default", { label: t(match[1]) });
  return t(name);
}

function resolvePanelLinkGroup(panel: { linkGroup?: LinkGroup; linked?: boolean }): LinkGroup {
  if (
    panel.linkGroup === "none" ||
    panel.linkGroup === "red" ||
    panel.linkGroup === "blue" ||
    panel.linkGroup === "green" ||
    panel.linkGroup === "yellow"
  ) {
    return panel.linkGroup;
  }
  return panel.linked === false ? "none" : "red";
}

function VisibilityMount({
  panelId,
  focused,
  children,
}: {
  panelId: string;
  focused: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setVisible(Boolean(entry?.isIntersecting));
      },
      { root: null, threshold: 0.01, rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [panelId]);

  return (
    <div ref={hostRef} className="min-h-0 flex-1 overflow-auto">
      {visible || focused ? children : <PanelBody>{t("Panel paused while out of view.")}</PanelBody>}
    </div>
  );
}

export function LaunchpadWorkspace({ toolbarActions }: { toolbarActions?: ReactNode }) {
  const {
    undo, canUndo, exportWorkspace, importWorkspace,
    activeLayout,
    activeLayoutId,
    savedLayouts,
    setActiveLayoutId,
    createLayout,
    renameLayout,
    deleteLayout,
    addPanel,
    closePanel,
    updatePanel,
    updatePanelsLayout,
    reorderPanels,
    setPanelPoppedOut,
    panelRegistry,
    emitSymbolChange,
    lastBroadcastSymbol,
    symbolEventVersion,
    loadingLayouts,
  } = useLaunchpad();
  const t = useT();
  const importInput = useRef<HTMLInputElement>(null);
  const [transferError, setTransferError] = useState("");
  const globalTicker = useStockStore((s) => s.ticker);
  const setTicker = useStockStore((s) => s.setTicker);
  const loadTicker = useStockStore((s) => s.load);
  const [draggingPanelId, setDraggingPanelId] = useState<string | null>(null);
  const [editingLayoutId, setEditingLayoutId] = useState<string | null>(null);
  const [layoutNameDraft, setLayoutNameDraft] = useState("");
  const [panelTypeOpen, setPanelTypeOpen] = useState(false);
  const [focusedPanelId, setFocusedPanelId] = useState<string | null>(null);
  const [settingsPanelId, setSettingsPanelId] = useState<string | null>(null);
  const [panelSearch, setPanelSearch] = useState("");
  
  const panels = activeLayout?.panels ?? [];
  useEffect(() => {
    const focused = panels.find((panel) => panel.id === focusedPanelId);
    const group = focused ? activeLayout?.groups?.[resolvePanelLinkGroup(focused) as "red" | "blue" | "green" | "yellow"] : undefined;
    useWorkspaceContextStore.getState().setContext({ workspace_id: activeLayoutId, selected_symbols: focused?.symbol ? [focused.symbol] : panels.map((panel) => panel.symbol || "").filter(Boolean), date_range: group?.dateRange, filters: group ? { context_name: group.name, reporting_currency: group.currency } : undefined }, window.location.pathname);
    return () => useWorkspaceContextStore.getState().clearContext();
  }, [activeLayout, activeLayoutId, focusedPanelId]);

  const filteredPanelTypes = useMemo(() => 
    SUPPORTED_LAUNCHPAD_PANEL_TYPES.filter((type) => type.toLowerCase().includes(panelSearch.toLowerCase()) || t(type.replace(/-/g, " ")).toLowerCase().includes(panelSearch.toLowerCase())),
    [panelSearch, t]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key;
      if (/^[1-9]$/.test(key)) {
        const idx = Number(key) - 1;
        const panel = panels[idx];
        if (!panel) return;
        event.preventDefault();
        setFocusedPanelId(panel.id);
        const node = document.querySelector<HTMLElement>(`[data-launchpad-panel-id="${panel.id}"]`);
        node?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panels]);

  useEffect(() => {
    return subscribeSymbolLinkMessages((message) => {
      if (message.type === "panel-return" && message.panelId) {
        setPanelPoppedOut(message.panelId, false);
        return;
      }
      if (message.type === "symbol-change" && message.linkGroup !== "none" && message.symbol) {
        emitSymbolChange(message.symbol, undefined, message.linkGroup);
      }
    });
  }, [emitSymbolChange, setPanelPoppedOut]);

  if (!activeLayout) {
    return (
      <div className="p-3">
        <PanelFrame>
          <PanelBody>{t("No launchpad layout loaded.")}</PanelBody>
        </PanelFrame>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-2 rounded-sm border border-terminal-border bg-terminal-panel px-2 py-1">
        <div className="inline-flex items-center gap-2">
          <LayoutGrid className="h-4 w-4 text-terminal-accent" />
          <span className="ot-type-label text-terminal-accent">{t("Launchpad Presets")}</span>
          {loadingLayouts ? <span className="text-[10px] text-terminal-muted">{t("SYNCING...")}</span> : null}
        </div>
        <div className="ml-2 flex flex-wrap items-center gap-1">
          {savedLayouts.map((layout) => (
            <div key={layout.id} className="relative">
              {editingLayoutId === layout.id ? (
                <input
                  autoFocus
                  className="h-7 rounded-sm border border-terminal-accent bg-terminal-bg px-2 text-xs outline-none"
                  value={layoutNameDraft}
                  onChange={(e) => setLayoutNameDraft(e.target.value)}
                  onBlur={() => {
                    const next = layoutNameDraft.trim();
                    if (next) renameLayout(layout.id, next);
                    setEditingLayoutId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const next = layoutNameDraft.trim();
                      if (next) renameLayout(layout.id, next);
                      setEditingLayoutId(null);
                    }
                    if (e.key === "Escape") setEditingLayoutId(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveLayoutId(layout.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const action = window.prompt(t("Layout action: rename / delete"), "rename");
                    if (!action) return;
                    if (action.toLowerCase() === "delete") {
                      deleteLayout(layout.id);
                      return;
                    }
                    setEditingLayoutId(layout.id);
                    setLayoutNameDraft(layout.name);
                  }}
                  className={`h-7 rounded-sm border px-2 text-[11px] uppercase tracking-wide ${
                    layout.id === activeLayoutId
                      ? "border-terminal-accent bg-terminal-accent/10 text-terminal-accent"
                      : "border-terminal-border text-terminal-muted hover:text-terminal-text"
                  }`}
                >
                  {translateLayoutName(layout.name, t)}
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {toolbarActions}
          <button type="button" disabled={!canUndo} onClick={undo} className="rounded border border-terminal-border px-2 py-1 text-xs disabled:opacity-40">{t("Undo layout")}</button>
          <button type="button" onClick={() => {
            const url = URL.createObjectURL(new Blob([exportWorkspace()], { type: "application/json" }));
            const link = document.createElement("a"); link.href = url; link.download = "workspace.json"; link.click(); URL.revokeObjectURL(url);
          }} className="rounded border border-terminal-border px-2 py-1 text-xs">{t("Export workspace")}</button>
          <button type="button" onClick={() => importInput.current?.click()} className="rounded border border-terminal-border px-2 py-1 text-xs">{t("Import workspace")}</button>
          <input ref={importInput} type="file" accept="application/json,.json" className="hidden" aria-label={t("Import workspace file")} onChange={async (event) => {
            const file = event.target.files?.[0]; if (!file) return;
            try { if (file.size > 2_000_000) throw new Error(t("Workspace file exceeds 2 MB.")); importWorkspace(await file.text()); setTransferError(""); } catch (error) { setTransferError(error instanceof Error ? error.message : t("Import failed.")); }
            event.target.value = "";
          }} />
          <div className="relative">
            <button
              type="button"
              onClick={() => setPanelTypeOpen((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-sm border border-terminal-border px-2 text-[11px] hover:border-terminal-accent hover:text-terminal-accent"
            >
              <Plus className="h-3.5 w-3.5" /> {t("Panel")}
            </button>
            {panelTypeOpen ? (
              <div className="absolute right-0 top-8 z-40 w-48 rounded-sm border border-terminal-border bg-[#0F141B] p-2 shadow-xl">
                <div className="relative mb-2">
                  <Search className="absolute left-2 top-1.5 h-3 w-3 text-terminal-muted" />
                  <input
                    autoFocus
                    className="w-full rounded-sm border border-terminal-border bg-terminal-bg pl-7 pr-2 py-1 text-[10px] outline-none focus:border-terminal-accent"
                    placeholder={t("Search panels...")}
                    value={panelSearch}
                    onChange={(e) => setPanelSearch(e.target.value)}
                  />
                </div>
                <div className="max-h-60 overflow-auto">
                  {filteredPanelTypes.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => {
                        addPanel(type);
                        setPanelTypeOpen(false);
                        setPanelSearch("");
                      }}
                      className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-terminal-panel capitalize"
                    >
                      {t(type.replace(/-/g, " "))}
                    </button>
                  ))}
                  {filteredPanelTypes.length === 0 && (
                    <div className="px-2 py-1 text-[10px] text-terminal-muted italic text-center">{t("No matching panels")}</div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
          <button type="button" onClick={createLayout} className="inline-flex h-7 items-center gap-1 rounded-sm border border-terminal-border px-2 text-[11px] hover:border-terminal-accent hover:text-terminal-accent">
            <Plus className="h-3.5 w-3.5" /> {t("Layout")}
          </button>
        </div>
      </div>

      <WorkspaceGroupEditor />
      {transferError && <p role="alert" className="text-sm text-terminal-neg">{transferError}</p>}
      <div className="rounded-sm border border-terminal-border bg-[#0B1018] px-2 py-1 text-[11px] text-terminal-muted">
        {t("Linked symbol broadcast:")} <span className="ot-type-data text-terminal-text">{lastBroadcastSymbol || globalTicker || t("NONE")}</span>

        <span className="ml-4">{t("Linked panels follow the same symbol. Drag headers to move panels; drag the lower-right corner to resize.")}</span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-sm border border-terminal-border bg-terminal-bg p-2">
        <LaunchpadGrid
          panels={activeLayout.panels}
          onLayoutChange={(panels) => updatePanelsLayout(panels)}
          renderPanel={(panel) => {
            const PanelView = panelRegistry[panel.type];
            const panelLinkGroup = resolvePanelLinkGroup(panel);
            return (
              <PanelFrame
                key={panel.id}
                draggable
                onDragStart={() => setDraggingPanelId(panel.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingPanelId && draggingPanelId !== panel.id) reorderPanels(draggingPanelId, panel.id);
                  setDraggingPanelId(null);
                }}
                className={`flex h-full min-h-0 min-w-0 flex-col overflow-hidden ${focusedPanelId === panel.id ? "ring-1 ring-terminal-accent/70" : ""}`}
                tabIndex={0}
                onFocus={() => setFocusedPanelId(panel.id)}
                data-launchpad-panel-id={panel.id}
                data-testid="launchpad-panel-frame"
              >
                <PanelHeader
                  title={
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        draggable
                        className="launchpad-drag-handle cursor-grab text-terminal-muted"
                        aria-label={t("Drag {title}", { title: t(panel.title) })}
                        onDragStart={() => setDraggingPanelId(panel.id)}
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </button>
                      <span className="inline-flex rounded-sm border border-terminal-border px-1 text-[10px] text-terminal-muted">
                        {typeIconLabel(panel.type)}
                      </span>
                      <input
                        value={t(panel.title)}
                        onChange={(e) => updatePanel(panel.id, { title: e.target.value })}
                        title={t("Panel title")}
                        className="w-32 border-0 bg-transparent p-0 text-xs text-terminal-accent outline-none"
                        aria-label="Panel title"
                      />
                    </div>
                  }
                  subtitle={
                    <div className="inline-flex items-center gap-2 text-[10px]">
                      <span>{t(panel.type)}</span>
                      <input
                        value={panel.symbol || ""}
                        onChange={(e) => updatePanel(panel.id, { symbol: e.target.value.toUpperCase() })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const symbol = (e.currentTarget.value || "").trim().toUpperCase();
                            if (!symbol) return;
                            updatePanel(panel.id, { symbol });
                            setTicker(symbol);
                            void loadTicker();
                            if (panelLinkGroup !== "none") {
                              setGroupSymbol(panelLinkGroup, symbol, panel.id);
                              emitSymbolChange(symbol, panel.id, panelLinkGroup);
                            }
                          }
                        }}
                        placeholder={t("SYMBOL")}
                        className="w-20 rounded-sm border border-terminal-border bg-terminal-bg px-1 py-0 text-[10px] ot-type-data text-terminal-text outline-none focus:border-terminal-accent"
                        aria-label="Panel symbol"
                      />
                    </div>
                  }
                  linkGroup={panelLinkGroup}
                  onLinkGroupChange={(group) => {
                    updatePanel(panel.id, { linkGroup: group, linked: group !== "none" });
                    if (group !== "none" && panel.symbol) {
                      setGroupSymbol(group, panel.symbol, panel.id);
                      emitSymbolChange(panel.symbol, panel.id, group);
                    }
                  }}
                  onPopout={() => setPanelPoppedOut(panel.id, true)}
                  actions={
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const nextGroup = panelLinkGroup === "none" ? "red" : "none";
                          updatePanel(panel.id, { linkGroup: nextGroup, linked: nextGroup !== "none" });
                          if (nextGroup !== "none" && panel.symbol) {
                            setGroupSymbol(nextGroup, panel.symbol, panel.id);
                            emitSymbolChange(panel.symbol, panel.id, nextGroup);
                          }
                        }}
                        className={`rounded p-1 ${panelLinkGroup !== "none" ? "text-terminal-accent" : "text-terminal-muted hover:text-terminal-text"}`}
                        title={panelLinkGroup !== "none" ? t("Linked panel") : t("Unlinked panel")}
                        aria-label={panelLinkGroup !== "none" ? t("Disable panel link") : t("Enable panel link")}
                      >
                        {panelLinkGroup !== "none" ? <Link2 className="h-3.5 w-3.5" /> : <Unlink2 className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" onClick={() => setSettingsPanelId(settingsPanelId === panel.id ? null : panel.id)} aria-expanded={settingsPanelId === panel.id} className="rounded p-1 text-terminal-muted hover:text-terminal-text" aria-label={t("Panel settings")}>
                        <Settings className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => closePanel(panel.id)} className="rounded p-1 text-terminal-muted hover:text-rose-400" aria-label={t("Close panel")}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  }
                />
                {settingsPanelId === panel.id && <div className="flex flex-wrap gap-3 border-b border-terminal-border p-3 text-xs" role="group" aria-label={t("{title} settings", { title: t(panel.title) })}>
                  <label>{t("Title")} <input aria-label={t("Widget title")} className="block w-36 bg-terminal-bg p-2" value={t(panel.title)} onChange={(event) => updatePanel(panel.id, { title: event.target.value })} /></label>
                  <label>{t("Instrument")} <input aria-label={t("Widget instrument")} className="block w-28 bg-terminal-bg p-2" value={panel.symbol || ""} onChange={(event) => updatePanel(panel.id, { symbol: event.target.value.trim().toUpperCase() })} /></label>
                  {panel.type === "chart" && <label>{t("History range")} <select className="block bg-terminal-bg p-2" value={String(panel.props?.range || "3mo")} onChange={(event) => updatePanel(panel.id, { props: { ...panel.props, range: event.target.value } })}>{["1mo", "3mo", "6mo", "1y", "5y"].map((range) => <option key={range}>{range}</option>)}</select></label>}
                  {(panel.type === "greeks" || panel.type === "oi-chart") && <label>{t("Expiry (blank = nearest)")}<input type="date" className="block bg-terminal-bg p-2" value={String(panel.props?.expiry || "")} onChange={(event) => updatePanel(panel.id, { props: { ...panel.props, expiry: event.target.value } })} /></label>}
                  {panel.type === "portfolio-performance" && <label>{t("Benchmark")} <input className="block w-28 bg-terminal-bg p-2" value={String(panel.props?.benchmark || "")} placeholder={t("Default")} onChange={(event) => updatePanel(panel.id, { props: { ...panel.props, benchmark: event.target.value.trim().toUpperCase() } })} /></label>}
                  <button type="button" onClick={() => setSettingsPanelId(null)} className="underline">{t("Close settings")}</button>
                </div>}
                {panel.poppedOut ? (
                  <PanelBody className="flex min-h-[160px] flex-col items-center justify-center gap-3 text-center">
                    <div>
                      <div className="ot-type-panel-title text-terminal-accent">{t("Panel In External Window")}</div>
                      <div className="mt-1 text-xs text-terminal-muted">
                        {t("This panel is detached. Close the popout to restore it here, or recall it manually.")}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="rounded-sm border border-terminal-border px-3 py-1 text-xs text-terminal-text hover:border-terminal-accent hover:text-terminal-accent"
                      onClick={() => setPanelPoppedOut(panel.id, false)}
                    >
                      {t("Recall Panel")}
                    </button>
                  </PanelBody>
                ) : (
                  <Suspense fallback={<PanelBody>{t("Loading panel...")}</PanelBody>}>
                    <VisibilityMount panelId={panel.id} focused={focusedPanelId === panel.id}>
                      {PanelView ? <PanelView panel={panel} /> : <PanelBody>{t("Unsupported panel type: {type}", { type: panel.type })}</PanelBody>}
                    </VisibilityMount>
                  </Suspense>
                )}
              </PanelFrame>
            );
          }}
        />
      </div>
    </div>
  );
}
