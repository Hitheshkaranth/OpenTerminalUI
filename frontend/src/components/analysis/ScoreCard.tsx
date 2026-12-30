import React from "react";
import { useScores } from "../../hooks/useStocks";
import { useT, type TranslateVars } from "../../i18n";
import type { FundamentalScoresResponse } from "../../types";
import { formatMoney } from "../../utils/formatters";

interface ScoreCardProps {
    ticker: string;
}

type Translate = (text: string, vars?: TranslateVars) => string;

/** Measures built on working capital, operating income or free cash flow, which banks and insurers do not report in a comparable way. */
const NOT_FOR_FINANCIALS = new Set(["piotroski_f_score", "altman_z_score", "magic_formula_rank", "cash_conversion_cycle", "fcf_yield_pct"]);

export type Measure = { text: string; reason: null } | { text: null; reason: string };

/** The formatted value, or the reason there is none (`missing` lists absent inputs or a full sentence). `field` is a key of `missing`, dotted for nested fields. */
export function measure(
    t: Translate,
    data: FundamentalScoresResponse,
    field: string,
    value: number | null | undefined,
    format: (value: number) => string,
): Measure {
    if (data.financial && NOT_FOR_FINANCIALS.has(field)) {
        return { text: null, reason: t("Does not apply to banks and insurers") };
    }
    if (value != null && Number.isFinite(value)) return { text: format(value), reason: null };
    const [parent, leaf] = field.split(".");
    const inputs = data.missing?.[field] ?? (leaf ? data.missing?.[leaf] : undefined) ?? data.missing?.[parent] ?? [];
    return {
        text: null,
        reason: inputs.length ? t("Unavailable: {inputs}", { inputs: inputs.map((input) => t(input)).join(", ") }) : t("Not available"),
    };
}

export function piotroskiMeasure(t: Translate, data: FundamentalScoresResponse): Measure {
    const evaluated = data.piotroski_evaluated;
    return measure(t, data, "piotroski_f_score", evaluated > 0 ? data.piotroski_f_score : null, (passed) =>
        t("{passed} of {evaluated} checks", { passed, evaluated }),
    );
}

/** Says why fewer than all checks were run; null when the score is complete or absent. */
export function piotroskiNote(t: Translate, data: FundamentalScoresResponse): string | null {
    const skipped = data.piotroski_total - data.piotroski_evaluated;
    if (piotroskiMeasure(t, data).text === null || skipped <= 0) return null;
    const inputs = data.missing?.piotroski_f_score ?? [];
    const note = t("{skipped} of {total} checks could not be run", { skipped, total: data.piotroski_total });
    return inputs.length ? `${note}. ${t("Unavailable: {inputs}", { inputs: inputs.map((input) => t(input)).join(", ") })}` : note;
}

export function altmanZone(score: number): { label: string; color: string } {
    if (score < 1.81) return { label: "Distress zone (below 1.81)", color: "text-terminal-neg" };
    if (score <= 2.99) return { label: "Grey zone (1.81 to 2.99)", color: "text-terminal-warn" };
    return { label: "Safe zone (above 2.99)", color: "text-terminal-pos" };
}

export const percent = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

const ScoreBadge = ({ label, value, note, color = "text-terminal-text", bar }: { label: string, value: Measure, note?: string | null, color?: string, bar?: { pct: number, color: string } }) => (
    <div className="flex flex-col rounded border border-terminal-border bg-terminal-bg p-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-terminal-muted">{label}</span>
        <div className={`mt-2 text-2xl font-bold ${value.text === null ? "text-terminal-muted" : color}`}>{value.text ?? "—"}</div>
        {value.text !== null && bar && (
            <div className="mt-1 h-1.5 w-full rounded-full bg-terminal-border" data-testid="score-bar">
                <div className={`h-1.5 rounded-full ${bar.color}`} style={{ width: `${Math.min(Math.max(bar.pct, 0), 100)}%` }}></div>
            </div>
        )}
        {(value.reason ?? note) && <div className="mt-1 text-xs text-terminal-muted">{value.reason ?? note}</div>}
    </div>
);

const Item = ({ label, value }: { label: string, value: Measure }) => (
    <div>
        <div className="text-terminal-muted">{label}</div>
        <div className={`font-semibold ${value.text === null ? "text-terminal-muted" : "text-terminal-text"}`}>{value.text ?? "—"}</div>
        {value.reason && <div className="text-xs text-terminal-muted">{value.reason}</div>}
    </div>
);

const GOOD = { text: "text-terminal-pos", bar: "bg-terminal-pos/50" };
const MIXED = { text: "text-terminal-warn", bar: "bg-terminal-warn/50" };
const WEAK = { text: "text-terminal-neg", bar: "bg-terminal-neg/50" };
const NEUTRAL = { text: "text-terminal-text", bar: "bg-terminal-muted/50" };

function piotroskiTone(passed: number, evaluated: number, total: number) {
    // Passing the one or two checks that could be run says little, so an incomplete score gets no verdict colour.
    if (evaluated < total) return NEUTRAL;
    const share = passed / evaluated;
    return share >= 0.8 ? GOOD : share >= 0.5 ? MIXED : WEAK;
}

function pegTone(peg: number) {
    if (peg <= 0) return NEUTRAL;
    return peg <= 1 ? GOOD : peg <= 2 ? MIXED : WEAK;
}

export const ScoreCard: React.FC<ScoreCardProps> = ({ ticker }) => {
    const t = useT();
    const { data, isLoading, error } = useScores(ticker);

    if (isLoading) return <div className="h-32 animate-pulse rounded border border-terminal-border bg-terminal-panel"></div>;
    if (error || !data) return <div className="text-terminal-neg">{t("Failed to load scores")}</div>;

    const passed = data.piotroski_f_score ?? 0;
    const fScoreTone = piotroskiTone(passed, data.piotroski_evaluated, data.piotroski_total);
    const altman = measure(t, data, "altman_z_score", data.altman_z_score, (v) => v.toFixed(2));
    const zone = altman.text !== null && data.altman_z_score !== null ? altmanZone(data.altman_z_score) : null;
    const peg = data.peg_ratio ?? 0;
    const dupont = data.dupont_analysis;
    const times = (v: number) => `${v.toFixed(2)}x`;
    const roe = measure(t, data, "dupont_analysis.roe", dupont.roe, percent);

    return (
        <div className="rounded border border-terminal-border bg-terminal-panel p-4">
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-terminal-accent">{t("Fundamental Scorecard")}</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <ScoreBadge
                    label={t("Piotroski F-Score")}
                    value={piotroskiMeasure(t, data)}
                    note={piotroskiNote(t, data)}
                    color={fScoreTone.text}
                    bar={{ pct: (passed / data.piotroski_evaluated) * 100, color: fScoreTone.bar }}
                />
                <ScoreBadge label={t("Altman Z-Score")} value={altman} note={zone && t(zone.label)} color={zone?.color} />
                <ScoreBadge
                    label={t("Graham Number")}
                    value={measure(t, data, "graham_number", data.graham_number, (v) => formatMoney(v, data.currency))}
                />
                <ScoreBadge
                    label={t("PEG Ratio")}
                    value={measure(t, data, "peg_ratio", data.peg_ratio, (v) => v.toFixed(2))}
                    color={pegTone(peg).text}
                    bar={{ pct: (peg / 3) * 100, color: pegTone(peg).bar }}
                />
            </div>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded border border-terminal-border bg-terminal-bg p-3">
                    <h4 className="mb-2 font-medium text-terminal-accent">{t("DuPont Analysis")}</h4>
                    <div className="grid grid-cols-3 gap-2 text-sm">
                        <Item label={t("Net Margin")} value={measure(t, data, "dupont_analysis.profit_margin", dupont.profit_margin, percent)} />
                        <Item label={t("Asset Turnover")} value={measure(t, data, "dupont_analysis.asset_turnover", dupont.asset_turnover, times)} />
                        <Item label={t("Equity Multiplier")} value={measure(t, data, "dupont_analysis.equity_multiplier", dupont.equity_multiplier, times)} />
                    </div>
                    <div className="mt-2 text-xs font-medium text-terminal-accent">
                        {t("ROE:")} {roe.text ?? <span className="text-terminal-muted">— {roe.reason}</span>}
                    </div>
                </div>

                <div className="rounded border border-terminal-border bg-terminal-bg p-3">
                    <h4 className="mb-2 font-medium text-terminal-accent">{t("Valuation & Growth")}</h4>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                        <Item label={t("FCF Yield")} value={measure(t, data, "fcf_yield_pct", data.fcf_yield_pct, (v) => `${v.toFixed(2)}%`)} />
                        <Item
                            label={t("Cash Conv. Cycle")}
                            value={measure(t, data, "cash_conversion_cycle", data.cash_conversion_cycle, (v) => t("{days} days", { days: v.toFixed(0) }))}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
};
