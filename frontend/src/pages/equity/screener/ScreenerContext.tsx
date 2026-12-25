import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import {
  fetchPublicScreensV3,
  fetchSavedScreensV3,
  fetchScreenerPresetsV3,
  fetchScreenerUniversesV3,
  runScreenerV3,
} from "../../../api/client";
import type {
  ScreenerPresetV3,
  ScreenerRunResponseV3,
  UserScreenV3,
} from "../../../types";
import { t } from "../../../i18n";
import { consumePendingSavedView } from "../../../workspace/savedViewRestore";

export type ScreenerView = "table" | "charts" | "treemap" | "scatter" | "scorecard" | "split";
export type ScreenerTab = "library" | "custom" | "formula" | "saved" | "public";

type ScreenerContextValue = {
  loading: boolean;
  error: string | null;
  presets: ScreenerPresetV3[];
  savedScreens: UserScreenV3[];
  publicScreens: UserScreenV3[];
  activeSavedScreenId: string | null;
  setActiveSavedScreenId: (id: string | null) => void;
  tab: ScreenerTab;
  setTab: (tab: ScreenerTab) => void;
  selectedPresetId: string | null;
  setSelectedPresetId: (id: string | null) => void;
  query: string;
  setQuery: (query: string) => void;
  universe: string;
  setUniverse: (universe: string) => void;
  universes: Array<{ id: string; name: string }>;
  view: ScreenerView;
  setView: (view: ScreenerView) => void;
  result: ScreenerRunResponseV3 | null;
  selectedRow: Record<string, unknown> | null;
  setSelectedRow: (row: Record<string, unknown> | null) => void;
  loadSavedScreen: (screen: UserScreenV3) => void;
  refreshScreens: () => Promise<void>;
  run: (override?: Partial<{ query: string; preset_id: string | null }>) => Promise<void>;
};

const ScreenerContext = createContext<ScreenerContextValue | null>(null);

export function ScreenerProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presets, setPresets] = useState<ScreenerPresetV3[]>([]);
  const [savedScreens, setSavedScreens] = useState<UserScreenV3[]>([]);
  const [publicScreens, setPublicScreens] = useState<UserScreenV3[]>([]);
  const [activeSavedScreenId, setActiveSavedScreenId] = useState<string | null>(null);
  const [tab, setTab] = useState<ScreenerTab>("library");
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [query, setQuery] = useState("Market Capitalization > 500 AND ROE > 15 AND Debt to equity < 0.5");
  const [universe, setUniverse] = useState("nse_500");
  const [universes, setUniverses] = useState<Array<{ id: string; name: string }>>([]);
  const [view, setView] = useState<ScreenerView>("table");
  const [result, setResult] = useState<ScreenerRunResponseV3 | null>(null);
  const [selectedRow, setSelectedRow] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    const payload = consumePendingSavedView(window.location.pathname);
    if (!payload) return;
    const filters = payload.filters ?? {};
    const activeTabs = payload.activeTabs ?? {};
    if (typeof filters.query === "string") setQuery(filters.query);
    if (typeof filters.universe === "string") setUniverse(filters.universe);
    if (typeof filters.selectedPresetId === "string") setSelectedPresetId(filters.selectedPresetId);
    if (activeTabs.tab === "library" || activeTabs.tab === "custom" || activeTabs.tab === "formula" || activeTabs.tab === "saved" || activeTabs.tab === "public") setTab(activeTabs.tab);
    if (activeTabs.view === "table" || activeTabs.view === "charts" || activeTabs.view === "treemap" || activeTabs.view === "scatter" || activeTabs.view === "scorecard" || activeTabs.view === "split") setView(activeTabs.view);
  }, []);

  const defaultPresetAppliedRef = useRef(false);

  const refreshScreens = useCallback(async () => {
    const [presetItems, savedItems, publicItems, universeItems] = await Promise.all([
      fetchScreenerPresetsV3(),
      fetchSavedScreensV3(),
      fetchPublicScreensV3(),
      fetchScreenerUniversesV3().catch(() => [] as Array<{ id: string; name: string }>),
    ]);
    setPresets(presetItems);
    setSavedScreens(savedItems);
    setPublicScreens(publicItems);
    if (universeItems.length > 0) {
      setUniverses(universeItems);
    }
    // Default to the first preset only on the initial load; later refreshes (and loading a
    // saved screen, which clears the preset) must not clobber the user's current query.
    if (!defaultPresetAppliedRef.current && presetItems.length > 0 && !new URLSearchParams(window.location.search).has("screen")) {
      defaultPresetAppliedRef.current = true;
      setSelectedPresetId((current) => current ?? presetItems[0].id);
    }
  }, []);

  useEffect(() => {
    void refreshScreens();
  }, [refreshScreens]);

  useEffect(() => {
    if (!selectedPresetId) return;
    const selected = presets.find((preset) => preset.id === selectedPresetId);
    if (selected) {
      setQuery(selected.query);
    }
  }, [selectedPresetId, presets]);

  useEffect(() => {
    if (!activeSavedScreenId) return;
    if (!savedScreens.some((screen) => screen.id === activeSavedScreenId)) {
      setActiveSavedScreenId(null);
    }
  }, [activeSavedScreenId, savedScreens]);

  const loadSavedScreen = useCallback((screen: UserScreenV3) => {
    setSelectedPresetId(null);
    setActiveSavedScreenId(screen.id);
    setQuery(screen.query);
  }, []);

  const run = useCallback(
    async (override?: Partial<{ query: string; preset_id: string | null }>) => {
      setLoading(true);
      setError(null);
      try {
        const payloadPresetId = override?.preset_id === undefined ? selectedPresetId : override.preset_id;
        const data = await runScreenerV3({
          query: override?.query ?? query,
          preset_id: payloadPresetId ?? undefined,
          universe,
          limit: 250,
          offset: 0,
          // No explicit sort: the backend applies the preset's own ranking
          // (e.g. quality_score) and otherwise ranks by market cap.
          include_sparklines: true,
        });
        setResult(data);
        setSelectedRow(data.results[0] ?? null);
        const unavailable = Array.isArray(data.unavailable_fields) ? data.unavailable_fields : [];
        if (!data.total_results && unavailable.length) {
          setError(
            t("No stock in this universe has data for {fields}, so filters on those fields cannot match.", {
              fields: unavailable.join(", "),
            }),
          );
        }
      } catch (err) {
        if (typeof err === "object" && err !== null && "response" in err) {
          const response = (err as { response?: { data?: { detail?: unknown } } }).response;
          if (typeof response?.data?.detail === "string") {
            setError(response.data.detail);
          } else if (Array.isArray(response?.data?.detail)) {
            setError(`Validation failed: ${response.data.detail.map((item) => JSON.stringify(item)).join("; ")}`);
          } else {
            setError("Failed to run screener");
          }
        } else {
          setError(err instanceof Error ? err.message : "Failed to run screener");
        }
      } finally {
        setLoading(false);
      }
    },
    [query, selectedPresetId, universe],
  );

  const value = useMemo<ScreenerContextValue>(
    () => ({
      loading,
      error,
      presets,
      savedScreens,
      publicScreens,
      activeSavedScreenId,
      setActiveSavedScreenId,
      tab,
      setTab,
      selectedPresetId,
      setSelectedPresetId,
      query,
      setQuery,
      universe,
      setUniverse,
      universes,
      view,
      setView,
      result,
      selectedRow,
      setSelectedRow,
      loadSavedScreen,
      refreshScreens,
      run,
    }),
    [
      loading,
      error,
      presets,
      savedScreens,
      publicScreens,
      activeSavedScreenId,
      tab,
      selectedPresetId,
      query,
      universe,
      universes,
      view,
      result,
      selectedRow,
      loadSavedScreen,
      refreshScreens,
      run,
    ],
  );

  return <ScreenerContext.Provider value={value}>{children}</ScreenerContext.Provider>;
}

export function useScreenerContext() {
  const ctx = useContext(ScreenerContext);
  if (!ctx) {
    throw new Error("useScreenerContext must be used inside ScreenerProvider");
  }
  return ctx;
}
