import type { ReactNode } from "react";

import { useT } from "../../i18n";

type GuidedAction = {
  label: string;
  onClick?: () => void;
  href?: string;
};

export function GuidedEmptyState({
  title,
  message,
  actions = [],
  icon = "EMPTY",
}: {
  title: string;
  message: string;
  actions?: GuidedAction[];
  icon?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="rounded-sm border border-dashed border-terminal-border bg-terminal-bg/60 px-3 py-4 text-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded-sm border border-terminal-border px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-terminal-accent">
              {icon}
            </span>
            <span className="font-semibold uppercase tracking-[0.12em] text-terminal-text">{t(title)}</span>
          </div>
          <p className="mt-2 max-w-2xl text-xs text-terminal-muted">{t(message)}</p>
        </div>
        {actions.length ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {actions.map((action) =>
              action.href ? (
                <a
                  key={action.label}
                  href={action.href}
                  className="rounded-sm border border-terminal-border px-2 py-1 text-[11px] uppercase tracking-[0.12em] text-terminal-muted hover:border-terminal-accent hover:text-terminal-accent"
                >
                  {t(action.label)}
                </a>
              ) : (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  className="rounded-sm border border-terminal-border px-2 py-1 text-[11px] uppercase tracking-[0.12em] text-terminal-muted hover:border-terminal-accent hover:text-terminal-accent"
                >
                  {t(action.label)}
                </button>
              ),
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
