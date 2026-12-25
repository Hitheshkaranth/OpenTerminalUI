// OWNER: agent P (swarm fi_v1). One-click research note export, rendered next
// to "EXPORT REPORT" in the Security Hub header. The TerminalDropdown trigger is
// the "Research note" button; the menu offers the two export formats. Export
// name + props are part of the shared contract, so keep them.
import { useCallback, useEffect, useState } from "react";

import { TerminalDropdown } from "../terminal/TerminalDropdown";
import { extractApiErrorMessage } from "../../api/base";
import { useT } from "../../i18n";
import {
  downloadMarkdown,
  gatherResearchData,
  openPrintWindow,
  type ResearchNoteData,
} from "../../api/researchNote";

export type ResearchNoteButtonProps = { symbol: string; market?: string };

type Phase = "idle" | "loading" | "ready" | "error";

const exportItems = [
  { id: "markdown", label: "Markdown (.md)" },
  { id: "print", label: "Print-ready HTML" },
];

export function ResearchNoteButton({ symbol, market = "NSE" }: ResearchNoteButtonProps) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("idle");
  const [data, setData] = useState<ResearchNoteData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setData(null);
    setError(null);
    gatherResearchData(symbol, market)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setPhase("ready");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(extractApiErrorMessage(err, "Could not build research note"));
          setPhase("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, market]);

  const onMarkdown = useCallback(() => {
    if (!data) return;
    downloadMarkdown(symbol, data);
  }, [data, symbol]);

  const onPrint = useCallback(() => {
    if (!data) return;
    openPrintWindow(data);
  }, [data]);

  const onItemSelect = (id: string) => {
    if (id === "markdown") onMarkdown();
    else onPrint();
  };

  const label =
    phase === "loading"
      ? t("Loading…")
      : phase === "error"
        ? t("Failed")
        : t("Research note");

  return (
    <div className="relative inline-flex flex-col items-start">
      <TerminalDropdown
        aria-label={t("Export research note for {symbol}", { symbol })}
        label={label}
        items={exportItems.map((item) => ({ ...item, label: t(item.label) }))}
        onSelect={onItemSelect}
        size="md"
        variant={phase === "ready" ? "accent" : "default"}
        disabled={phase === "loading"}
        loading={phase === "loading"}
      />
      {phase === "error" && error ? (
        <span role="status" aria-live="polite" className="mt-1 max-w-[14rem] break-all text-[10px] text-terminal-muted">
          {t(error)}
        </span>
      ) : null}
    </div>
  );
}