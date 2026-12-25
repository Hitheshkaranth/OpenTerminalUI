import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useShortcutStore, type KeyboardShortcut } from "../store/shortcutStore";

/** How long the second key of a sequence such as "g h" may follow the first. */
export const SEQUENCE_TIMEOUT_MS = 1200;

type Parsed = { ctrl: boolean; sequence: string[] };

export function parseShortcut(keys: string): Parsed {
  const text = keys.trim().toLowerCase();
  if (text.includes("+")) {
    const parts = text.split("+").map((p) => p.trim());
    return { ctrl: parts[0] === "ctrl", sequence: [parts[parts.length - 1]] };
  }
  return { ctrl: false, sequence: text.split(/\s+/).filter(Boolean) };
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/**
 * Match a keydown against the shortcut list. `pending` is the first key of a sequence typed
 * just before. Returns the shortcut to run, or the key to remember as a sequence prefix.
 */
export function matchShortcut(
  shortcuts: KeyboardShortcut[],
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
  pending: string | null,
): { run?: KeyboardShortcut; prefix?: string } {
  const key = event.key.toLowerCase();
  const ctrl = event.ctrlKey || event.metaKey;
  for (const s of shortcuts) {
    const p = parseShortcut(s.keys);
    if (p.ctrl) {
      if (ctrl && !event.altKey && p.sequence[0] === key) return { run: s };
      continue;
    }
    if (ctrl || event.altKey) continue;
    if (p.sequence.length === 1 && !pending && p.sequence[0] === key) return { run: s };
    if (p.sequence.length === 2 && pending === p.sequence[0] && p.sequence[1] === key) return { run: s };
  }
  if (!ctrl && !event.altKey && shortcuts.some((s) => {
    const p = parseShortcut(s.keys);
    return !p.ctrl && p.sequence.length === 2 && p.sequence[0] === key;
  })) {
    return { prefix: key };
  }
  return {};
}

export function useKeyboardShortcuts() {
  const navigate = useNavigate();
  const { shortcuts } = useShortcutStore();

  useEffect(() => {
    let pending: string | null = null;
    let pendingAt = 0;

    const executeAction = (action: string) => {
      if (action.startsWith("/")) {
        navigate(action);
      } else {
        window.dispatchEvent(new CustomEvent("otui-action", { detail: action }));
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const ctrl = event.ctrlKey || event.metaKey;
      // Plain keys never fire while typing; Ctrl/Cmd shortcuts still do.
      if (!ctrl && isTypingTarget(event.target)) return;
      if (pending && Date.now() - pendingAt > SEQUENCE_TIMEOUT_MS) pending = null;

      const result = matchShortcut(shortcuts, event, pending);
      if (result.run) {
        pending = null;
        event.preventDefault();
        executeAction(result.run.action);
        return;
      }
      pending = result.prefix ?? null;
      pendingAt = Date.now();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [shortcuts, navigate]);
}
