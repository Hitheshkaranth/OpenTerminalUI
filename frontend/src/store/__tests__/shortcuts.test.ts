import { describe, expect, it } from "vitest";

import { matchShortcut, parseShortcut } from "../../hooks/useKeyboardShortcuts";
import { DEFAULT_SHORTCUTS, mergeWithDefaults } from "../shortcutStore";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("keyboard shortcuts", () => {
  it("parses ctrl combos and sequences", () => {
    expect(parseShortcut("ctrl+g")).toEqual({ ctrl: true, sequence: ["g"] });
    expect(parseShortcut("g h")).toEqual({ ctrl: false, sequence: ["g", "h"] });
  });

  it("runs a g sequence only after its prefix", () => {
    const first = matchShortcut(DEFAULT_SHORTCUTS, key("g"), null);
    expect(first.run).toBeUndefined();
    expect(first.prefix).toBe("g");
    expect(matchShortcut(DEFAULT_SHORTCUTS, key("w"), "g").run?.action).toBe("/equity/watchlist");
    expect(matchShortcut(DEFAULT_SHORTCUTS, key("b"), "g").run?.action).toBe("/backtesting");
    expect(matchShortcut(DEFAULT_SHORTCUTS, key("w"), null).run).toBeUndefined();
  });

  it("matches Ctrl and Cmd combos", () => {
    const list = [{ id: "x", label: "X", keys: "ctrl+e", action: "do-x", category: "navigation" as const }];
    expect(matchShortcut(list, key("e", { ctrlKey: true }), null).run?.action).toBe("do-x");
    expect(matchShortcut(list, key("e", { metaKey: true }), null).run?.action).toBe("do-x");
    expect(matchShortcut(list, key("e"), null).run).toBeUndefined();
  });

  it("lists the g shortcuts in the Ctrl+/ help without conflicts", async () => {
    const { SHORTCUT_SPECS, findShortcutConflicts } = await import("../../components/layout/commanding");
    expect(SHORTCUT_SPECS.find((s) => s.id === "nav.watchlist")?.combo).toBe("G → W");
    expect(SHORTCUT_SPECS.some((s) => s.id === "news.open")).toBe(false);
    expect(findShortcutConflicts()).toEqual([]);
  });

  it("drops removed shortcuts from saved state but keeps custom keys", () => {
    const merged = mergeWithDefaults([
      { id: "hot-key-panel", label: "Toggle Trading Panel", keys: "ctrl+t", action: "toggle-trading-panel", category: "navigation" },
      { id: "watchlist", label: "Watchlist", keys: "g l", action: "/equity/watchlist", category: "navigation" },
    ]);
    expect(merged.some((s) => s.id === "hot-key-panel")).toBe(false);
    expect(merged.find((s) => s.id === "watchlist")?.keys).toBe("g l");
    expect(merged).toHaveLength(DEFAULT_SHORTCUTS.length);
  });
});
