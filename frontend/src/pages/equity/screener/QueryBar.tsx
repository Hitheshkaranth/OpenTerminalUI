import { TerminalBadge } from "../../../components/terminal/TerminalBadge";
import { TerminalButton } from "../../../components/terminal/TerminalButton";
import { TerminalInput } from "../../../components/terminal/TerminalInput";
import { TerminalPanel } from "../../../components/terminal/TerminalPanel";
import { useT } from "../../../i18n";
import { useScreenerContext } from "./ScreenerContext";

export function QueryBar() {
  const t = useT();
  const {
    query,
    setQuery,
    run,
    loading,
    selectedPresetId,
    presets,
    activeSavedScreenId,
    savedScreens,
    tab,
    universe,
    setUniverse,
    universes,
  } = useScreenerContext();
  const activePreset = presets.find((preset) => preset.id === selectedPresetId) ?? null;
  const activeSavedScreen = savedScreens.find((screen) => screen.id === activeSavedScreenId) ?? null;
  const activeLabel = activeSavedScreen
    ? t("Saved screen: {name}", { name: activeSavedScreen.name })
    : activePreset
      ? t("Preset: {name}", { name: activePreset.name })
      : t("Custom query");

  return (
    <TerminalPanel
      title={t("Query")}
      subtitle={activeLabel}
      actions={(
        <div className="flex items-center gap-1">
          <TerminalInput
            as="select"
            className="h-7 py-0 text-[11px]"
            value={universe}
            onChange={(event) => setUniverse(event.target.value)}
            title={t("Screening universe")}
          >
            {universes.length > 0 ? (
              universes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))
            ) : (
              <option value={universe}>{universe}</option>
            )}
          </TerminalInput>
          <TerminalButton variant="default" size="sm" onClick={() => void run({ query, preset_id: activeSavedScreen ? null : selectedPresetId })} disabled={loading}>
            {loading ? t("Running") : t("Run")}
          </TerminalButton>
          {activeSavedScreen || activePreset ? (
            <TerminalButton
              variant="accent"
              size="sm"
              onClick={() => void run({ query: activeSavedScreen?.query ?? query, preset_id: activeSavedScreen ? null : activePreset?.id ?? null })}
              disabled={loading}
            >
              {t("Run Active")}
            </TerminalButton>
          ) : null}
        </div>
      )}
    >
      <div className="mb-2 flex flex-wrap gap-1">
        <TerminalBadge variant="accent">{tab}</TerminalBadge>
        <TerminalBadge variant="neutral">{universe}</TerminalBadge>
        {activePreset ? <TerminalBadge variant="info">{activePreset.category}</TerminalBadge> : null}
        {activeSavedScreen ? <TerminalBadge variant="live">{activeSavedScreen.name}</TerminalBadge> : null}
      </div>
      <TerminalInput
        as="textarea"
        rows={5}
        className="font-mono text-[11px]"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
    </TerminalPanel>
  );
}
