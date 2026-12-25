import { apiFetch, extractApiErrorMessage } from "../api/base";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export type TearSheetLab = "model-lab" | "portfolio-lab";

export function tearSheetPath(lab: TearSheetLab, runId: string): string {
  return `/api/reports/tearsheets/${lab}/${encodeURIComponent(runId)}?download=false`;
}

function writeMessage(win: Window, message: string): void {
  try {
    win.document.title = message;
    win.document.body.textContent = message;
  } catch {
    // The window may already have navigated or been closed.
  }
}

/**
 * Open a run's tear-sheet in a new tab.
 *
 * The report endpoint needs the bearer token, which a plain `window.open(url)` never
 * sends. The tab is opened synchronously (so popup blockers allow it), the HTML is
 * fetched with the authenticated client, and the tab is pointed at a blob URL.
 */
export async function openTearSheet(lab: TearSheetLab, runId: string, t: Translate): Promise<void> {
  const win = window.open("", "_blank");
  if (win) {
    win.opener = null;
    writeMessage(win, t("Loading tear-sheet…"));
  }
  try {
    const response = await apiFetch(tearSheetPath(lab, runId));
    if (!response.ok) {
      let detail = "";
      try {
        const body = await response.json();
        detail = typeof body?.detail === "string" ? body.detail : "";
      } catch {
        detail = "";
      }
      throw new Error(detail || `HTTP ${response.status}`);
    }
    const html = await response.text();
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    if (win) win.location.href = url;
    else window.open(url, "_blank", "noopener,noreferrer");
    // Give the new tab time to load the document before releasing the blob.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    const message = t("Could not load the tear-sheet: {error}", { error: extractApiErrorMessage(error, t("Request failed.")) });
    if (win) writeMessage(win, message);
    else window.alert(message);
  }
}
