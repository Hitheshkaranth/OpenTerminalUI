import React from "react";

import { useEvents } from "../../hooks/useStocks";
import type { MarketEvent } from "../../types";
import { useT } from "../../i18n";
import { formatDateTime as fmtDateTime } from "../../i18n/format";

export const EventCalendar: React.FC = () => {
    const t = useT();
    const { data, isLoading } = useEvents();

    if (isLoading) return <div className="h-64 animate-pulse rounded border border-terminal-border bg-terminal-panel"></div>;

    return (
        <div className="rounded border border-terminal-border bg-terminal-panel p-4">
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Upcoming Events")}</h3>
            <div className="space-y-4">
                {/* Event dates are date-only ("YYYY-MM-DD" → UTC midnight); read them in UTC so
                    users west of UTC don't see the previous day. */}
                {data && data.map((evt: MarketEvent, idx: number) => (
                    <div key={idx} className="flex items-start space-x-3 border-l-2 border-terminal-accent pl-3">
                        <div className="flex-shrink-0 w-12 text-center">
                            <div className="text-xs uppercase text-terminal-muted">{fmtDateTime(new Date(evt.date), { month: "short", timeZone: "UTC" }, "default")}</div>
                            <div className="text-xl font-bold text-terminal-text">{new Date(evt.date).getUTCDate()}</div>
                        </div>
                        <div>
                            <div className="font-medium text-terminal-text">{evt.ticker}</div>
                            <div className="text-sm text-terminal-muted">{evt.event}</div>
                        </div>
                    </div>
                ))}
                {!data?.length && <div className="text-sm text-terminal-muted">{t("No upcoming events found.")}</div>}
            </div>
        </div>
    );
};
