import { useMemo } from "react";

import { TerminalPanel } from "../../../components/terminal/TerminalPanel";
import { useT } from "../../../i18n";
import { useScreenerContext } from "./ScreenerContext";

const CLAUSE_PATTERN = /^(.*?)\s*(<=|>=|!=|==|<|>|=)\s*(.*)$/;

/** Shows a screener clause with its field name translated ("Debt to equity < 0.5" → "资产负债率 < 0.5"). */
export function translateClause(clause: string, t: (text: string) => string): string {
  const match = CLAUSE_PATTERN.exec(clause);
  if (!match || !match[1]) return clause;
  const [, field, op, value] = match;
  const label = t(field);
  return label === field ? clause : `${label} ${op} ${value}`;
}

export function FilterChips() {
  const t = useT();
  const { query } = useScreenerContext();
  const chips = useMemo(() => query.split(/\bAND\b/i).map((piece) => piece.trim()).filter(Boolean), [query]);

  return (
    <TerminalPanel title={t("Active Filters")} subtitle={t("{count} clauses", { count: chips.length })}>
      <div className="flex flex-wrap gap-1">
        {chips.map((chip, idx) => (
          <span key={`${chip}-${idx}`} className="inline-flex items-center rounded-sm border border-terminal-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-terminal-muted">
            {translateClause(chip, t)}
          </span>
        ))}
      </div>
    </TerminalPanel>
  );
}
