import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface KeyboardShortcut {
  id: string;
  label: string;
  /** "ctrl+g" (Ctrl or Cmd), a single key such as "/", or a two-key sequence such as "g h". */
  keys: string;
  /** A route ("/equity/news") or an app action sent as an `otui-action` event. */
  action: string;
  category: "navigation";
}

interface ShortcutState {
  shortcuts: KeyboardShortcut[];
  updateShortcut: (id: string, newKeys: string) => void;
  resetAll: () => void;
}

// Navigation uses "g" sequences because the browser keeps Ctrl+W/N/T/P for itself.
// Ctrl+G (GO bar) and Ctrl+/ (shortcut help) are handled by CommandBar and CommandPalette,
// and the help lists these through SHORTCUT_SPECS.
export const DEFAULT_SHORTCUTS: KeyboardShortcut[] = [
  { id: "market-heatmap", label: "Market Heatmap", keys: "g h", action: "/equity/heatmap", category: "navigation" },
  { id: "screener", label: "Screener", keys: "g s", action: "/equity/screener", category: "navigation" },
  { id: "portfolio", label: "Portfolio", keys: "g p", action: "/equity/portfolio", category: "navigation" },
  { id: "watchlist", label: "Watchlist", keys: "g w", action: "/equity/watchlist", category: "navigation" },
  { id: "news", label: "News", keys: "g n", action: "/equity/news", category: "navigation" },
  { id: "chart-workstation", label: "Chart Workstation", keys: "g c", action: "/equity/chart-workstation", category: "navigation" },
  { id: "backtesting", label: "Backtesting", keys: "g b", action: "/backtesting", category: "navigation" },
];

/** Keep keys a user changed for shortcuts that still exist; take everything else from the defaults. */
export function mergeWithDefaults(saved: KeyboardShortcut[] | undefined): KeyboardShortcut[] {
  const custom = new Map((saved ?? []).map((s) => [s.id, s.keys]));
  return DEFAULT_SHORTCUTS.map((s) => ({ ...s, keys: custom.get(s.id) ?? s.keys }));
}

export const useShortcutStore = create<ShortcutState>()(
  persist(
    (set) => ({
      shortcuts: DEFAULT_SHORTCUTS,
      updateShortcut: (id, newKeys) => set((state) => ({
        shortcuts: state.shortcuts.map((s) => s.id === id ? { ...s, keys: newKeys } : s)
      })),
      resetAll: () => set({ shortcuts: DEFAULT_SHORTCUTS }),
    }),
    {
      name: "otui-shortcuts",
      version: 2,
      // v1 stored the whole list, including dead Ctrl+T/G and Ctrl+/ entries; rebuild it from the defaults.
      migrate: (persisted) => ({
        shortcuts: mergeWithDefaults((persisted as { shortcuts?: KeyboardShortcut[] } | undefined)?.shortcuts),
      }) as ShortcutState,
      merge: (persisted, current) => ({
        ...current,
        shortcuts: mergeWithDefaults((persisted as { shortcuts?: KeyboardShortcut[] } | undefined)?.shortcuts),
      }),
    }
  )
);
