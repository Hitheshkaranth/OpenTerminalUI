import { useState } from "react";

import { exportScreenerV3 } from "../../../api/client";
import { TerminalBadge } from "../../../components/terminal/TerminalBadge";
import { TerminalButton } from "../../../components/terminal/TerminalButton";
import { TerminalPanel } from "../../../components/terminal/TerminalPanel";
import { useT } from "../../../i18n";
import { useScreenerContext } from "./ScreenerContext";

export function StatusBar() {
  const t = useT();
  const {
    result,
    universe,
    tab,
    selectedPresetId,
    presets,
    activeSavedScreenId,
    savedScreens,
  } = useScreenerContext();
  const [exporting, setExporting] = useState<"csv" | "xlsx" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = result?.results || [];
  const activePreset = presets.find((preset) => preset.id === selectedPresetId) ?? null;
  const activeSavedScreen = savedScreens.find((screen) => screen.id === activeSavedScreenId) ?? null;
  const activeLabel = activeSavedScreen
    ? t("Saved: {name}", { name: activeSavedScreen.name })
    : activePreset
      ? t("Preset: {name}", { name: activePreset.name })
      : t("Custom query");

  async function runExport(format: "csv" | "xlsx" | "pdf") {
    if (!rows.length) return;
    setError(null);
    setExporting(format);
    try {
      const blob = await exportScreenerV3(format, {
        rows,
        title: "Screener Export",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `screener-${Date.now()}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to export results"));
    } finally {
      setExporting(null);
    }
  }

  return (
    <TerminalPanel title={t("Status")} subtitle={t("Result Snapshot")}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-terminal-muted">
          {t("{count} results | Universe: {universe} | Tab: {tab}", { count: result?.total_results ?? 0, universe, tab: t(tab) })} | {activeLabel}
        </div>
        <div className="flex flex-wrap gap-1">
          <TerminalButton size="sm" variant="default" loading={exporting === "csv"} disabled={!rows.length} onClick={() => void runExport("csv")}>{t("Export CSV")}</TerminalButton>
          <TerminalButton size="sm" variant="default" loading={exporting === "xlsx"} disabled={!rows.length} onClick={() => void runExport("xlsx")}>{t("Export XLSX")}</TerminalButton>
          <TerminalButton size="sm" variant="default" loading={exporting === "pdf"} disabled={!rows.length} onClick={() => void runExport("pdf")}>{t("Export PDF")}</TerminalButton>
        </div>
      </div>
      {error ? <div className="mt-2 rounded-sm border border-terminal-neg bg-terminal-neg/10 px-2 py-1 text-xs text-terminal-neg">{error}</div> : null}
      {!rows.length ? <div className="mt-2 text-[11px] text-terminal-muted">{t("Run a screen to enable exports.")}</div> : null}
      {rows.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <TerminalBadge variant="live">{t("{count} preview rows ready", { count: rows.length })}</TerminalBadge>
          <TerminalBadge variant="neutral">{result?.execution_time_ms ?? 0} ms</TerminalBadge>
          <TerminalBadge variant="info">{activeLabel}</TerminalBadge>
        </div>
      ) : null}
    </TerminalPanel>
  );
}
