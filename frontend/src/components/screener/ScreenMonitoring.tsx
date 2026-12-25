import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listScreenSchedules, patchScreenSchedule, previewScreenSchedule, runScreenSchedule, saveScreenSchedule } from "../../api/screenMonitoring";
import type { ScreenCoverage, ScreenPreview, ScreenSchedule, ScheduleInput } from "../../api/screenMonitoring";
import { createDossier, emptyDossier } from "../../api/researchDossiers";
import { extractApiErrorMessage } from "../../api/base";
import { ScreenCoverageChart, ScreenChangesChart, ScreenMetricChangeChart } from "./ScreenMonitoringCharts";
import { screenMetricComparisons, screenMetricMeta, screenMetricValue } from "./screenChartData";
import { t as translateNow, useT } from "../../i18n";
import "./ScreenMonitoring.css";
import { formatDateTime as fmtDateTime } from "../../i18n/format";

const number = (value: number | undefined) => value == null ? translateNow("Unavailable") : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
const date = (value: string) => fmtDateTime(new Date(value));
function Coverage({ value }: { value: ScreenCoverage }) {
  const t = useT();
  return <div className="screen-monitor-coverage"><ScreenCoverageChart coverage={value} /><p>{t("Checked {evaluated} of {requested} companies · {missing} missing · {stale} stale · {incomplete} incomplete", { evaluated: value.evaluated, requested: value.requested, missing: value.missing.length, stale: value.stale.length, incomplete: value.unknown.length })}</p>
    {(value.missing.length + value.stale.length + value.unknown.length > 0) && <details><summary>{t("Review coverage gaps")}</summary>
      {([['Missing', value.missing], ['Stale', value.stale], ['Incomplete measurements or date', value.unknown]] as const).map(([label, items]) => items.length ? <p key={label}><strong>{t(label)}:</strong> {items.join(", ")}</p> : null)}
      <p>{t("Unavailable data never counts as a company leaving your screen.")}</p></details>}</div>;
}

export function ScreenMonitoring({ screen, universe, onRestoreUniverse }: { screen: { id: string; name: string; query: string }; universe: string; onRestoreUniverse?: (universe: string) => void }) {
  const t = useT();
  const dossierNotice = useRef("");
  const [tab, setTab] = useState<"matches" | "changes" | "schedule">(new URLSearchParams(window.location.search).has("screen") ? "changes" : "matches");
  const [schedule, setSchedule] = useState<ScreenSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [frequency, setFrequency] = useState<"daily" | "weekly">("daily");
  const [maxAge, setMaxAge] = useState(168);
  const [preview, setPreview] = useState<ScreenPreview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createdDossierId, setCreatedDossierId] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    const request = ++generation.current;
    setLoading(true); setError(""); setNotice(""); setSchedule(null); setPreview(null);
    listScreenSchedules().then((items) => {
      if (generation.current !== request) return;
      const found = items.find((item) => item.screen_id === screen.id) ?? null;
      setSchedule(found); if (found) onRestoreUniverse?.(found.universe); setFrequency(found?.frequency ?? "daily"); setMaxAge(found?.max_age_hours ?? 168);
    }).catch((e) => { if (generation.current === request) setError(extractApiErrorMessage(e, t("Could not load screen monitoring."))); })
      .finally(() => { if (generation.current === request) setLoading(false); });
    return () => { generation.current++; };
  }, [screen.id, onRestoreUniverse]);
  useEffect(() => { setPreview(null); }, [screen.query, universe, frequency, maxAge]);
  const input: ScheduleInput = { screen_id: screen.id, universe, market: ["sp_500", "nasdaq_100", "us_all"].includes(universe) ? "US" : "IN", frequency, enabled: true, max_age_hours: maxAge };
  const previewKey = useRef("");
  previewKey.current = JSON.stringify({ ...input, query: screen.query });
  async function action(fn: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError(extractApiErrorMessage(e, t("The action could not be completed. Try again."))); } finally { setBusy(false); }
  }
  async function dossier(symbol: string) {
    const saved = await createDossier({ ...emptyDossier(), title: `${symbol}: ${screen.name}`, symbol, market: input.market, thesis: `Research candidate from ${screen.name}. Screening is a starting point; review the evidence before forming a thesis.` });
    setCreatedDossierId(saved.id);
    const message = t("Research dossier created for {symbol}.", { symbol });
    dossierNotice.current = message;
    setNotice(message);
    return saved;
  }
  return <section className="screen-monitor" aria-label={t("Monitoring {name}", { name: screen.name })}>
    <div className="screen-monitor-heading"><div><h2>{t("Follow this screen")}</h2><p>{screen.name}{schedule ? ` · ${schedule.universe}` : ""}{schedule?.last_run_at ? ` · ${t("Last checked {time}", { time: date(schedule.last_run_at) })}` : ` · ${t("No completed checks yet")}`}</p></div>
      {schedule && <button type="button" disabled={busy || loading} onClick={() => void action(async () => { setSchedule(await runScreenSchedule(schedule.id)); setNotice(t("Screen check completed.")); })}>{busy ? t("Working…") : t("Check now")}</button>}</div>
    <nav aria-label={t("Saved screen monitoring views")}>{([['matches', 'Current matches'], ['changes', 'Changes'], ['schedule', 'Schedule']] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{t(label)}</button>)}</nav>
    {loading && <p role="status">{t("Loading saved checks…")}</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice} {notice === dossierNotice.current && <Link to={`/equity/research-dossiers?id=${encodeURIComponent(createdDossierId)}`}>{t("Open research dossier")}</Link>}</p>}
    {schedule?.error && <p role="alert">{schedule.error}</p>}
    {!loading && tab !== "schedule" && <>
      {schedule?.coverage && <Coverage value={schedule.coverage} />}{schedule?.refresh && <p>{t("Provider refresh: {refreshed} of {attempted} attempted companies. Larger universes refresh in rotating batches.", { refreshed: schedule.refresh.refreshed, attempted: schedule.refresh.attempted })}</p>}
      {!schedule ? <div className="screen-monitor-empty"><p>{t("Follow changes to this saved screen over time.")}</p><button type="button" onClick={() => setTab("schedule")}>{t("Preview a schedule")}</button></div> : !schedule.last_run_at ? <p>{t("Run the first check to establish a baseline. Later checks will explain entries and exits.")}</p> : tab === "matches" ? <>
        {!schedule.matches.length ? <p>{schedule.coverage?.evaluated ? t("No matches among the companies checked.") : t("No companies could be evaluated. Review data coverage before drawing conclusions.")}</p> : <div className="screen-monitor-table screen-monitor-matches"><table aria-label={t("Monitored screen matches")}><thead><tr><th>{t("Company")}</th><th>{t("Observed measurements")}</th><th>{t("Observed at")}</th><th>{t("Research")}</th></tr></thead><tbody>{schedule.matches.map((match) => <tr key={match.symbol}><th scope="row">{match.symbol}</th><td data-label={t("Measurements")}>{Object.entries(match.values).map(([key, value]) => <span className="screen-monitor-value" key={key}>{key.replace(/_/g, " ")}: <strong>{number(value)}</strong></span>)}</td><td data-label={t("Observed at")}>{date(match.observed_at)}<small className="screen-monitor-source">{match.source}</small></td><td data-label={t("Research")}><button type="button" disabled={busy} onClick={() => void action(async () => { await dossier(match.symbol); })}>{t("Create dossier")}</button></td></tr>)}</tbody></table></div>}
      </> : <>
        <ScreenChangesChart changes={schedule.changes} />{!schedule.changes.length ? <p>{schedule.baseline ? t("Baseline established. Future checks will identify companies entering or leaving this screen.") : t("No membership changes were found in the companies checked.")}</p> : <div className="screen-monitor-changes">{schedule.changes.map((change) => <article key={change.id}><div className="screen-monitor-heading"><h3>{change.symbol} <span>{change.kind === "entered" ? t("entered this screen") : t("exited this screen")}</span></h3><time dateTime={change.observed_at}>{date(change.observed_at)}</time></div><p>{t("Conditions:")} {change.rules.join("; ")}</p><ScreenMetricChangeChart change={change} /><div className="screen-monitor-table"><table aria-label={t("Measurements for {symbol}", { symbol: change.symbol })}><thead><tr><th>{t("Metric")}</th><th>{t("Previous")}</th><th>{t("Current")}</th></tr></thead><tbody>{screenMetricComparisons(change).map(({metric, before, after}) => <tr key={metric}><th scope="row">{t(screenMetricMeta(metric).label)}</th><td>{screenMetricValue(before, metric)}</td><td>{screenMetricValue(after, metric)}</td></tr>)}</tbody></table></div><p>{change.source} · {t("Observed {time}", { time: date(change.data_observed_at) })}</p><button type="button" disabled={busy} onClick={() => void action(async () => { await dossier(change.symbol); })}>{t("Create dossier")}</button></article>)}</div>}
      </>}
    </>}
    {tab === "schedule" && <div className="screen-monitor-schedule"><p>{t("Check your saved conditions against available provider snapshots. Changes appear in your research inbox. The app must be running for scheduled checks.")}</p>
      <p><strong>{t("Saved query:")}</strong> {screen.query}</p><p><strong>{t("Universe:")}</strong> {universe}</p>
      <div className="screen-monitor-fields"><label>{t("Check frequency")}<select disabled={busy || loading} value={frequency} onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}><option value="daily">{t("Daily")}</option><option value="weekly">{t("Weekly")}</option></select></label><label>{t("Maximum observation age")}<select disabled={busy || loading} value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))}><option value={24}>{t("24 hours")}</option><option value={168}>{t("7 days")}</option><option value={720}>{t("30 days")}</option></select></label></div>
      <p>{t("Numerical comparisons joined by AND/OR are supported. Display sorting and LIMIT do not restrict membership. Unsupported or unavailable metrics are explained in the preview.")}</p>
      <div className="screen-monitor-actions"><button type="button" disabled={busy || loading} onClick={() => void action(async () => { const key = previewKey.current; const result = await previewScreenSchedule(input); if (key === previewKey.current) setPreview(result); })}>{t("Preview coverage")}</button>
      {schedule && <button type="button" disabled={busy || loading} onClick={() => void action(async () => { setSchedule(await patchScreenSchedule(schedule.id, { enabled: !schedule.enabled })); setNotice(schedule.enabled ? t("Schedule paused.") : t("Schedule resumed.")); })}>{schedule.enabled ? t("Pause schedule") : t("Resume schedule")}</button>}</div>
      {preview && <div className="screen-monitor-preview"><h3>{t("Schedule preview")}</h3><Coverage value={preview.coverage} /><p>{t("{count} current matches", { count: preview.matches.length })} · {t(frequency)} · {preview.delivery}</p><p>{preview.data_policy}</p><button type="button" disabled={busy} onClick={() => void action(async () => { setSchedule(await saveScreenSchedule(input)); setPreview(null); setNotice(t("Schedule enabled. The first check establishes your baseline.")); })}>{frequency === "daily" ? t("Enable daily checks") : t("Enable weekly checks")}</button></div>}
      {schedule && <p>{schedule.enabled ? t("Next check: {time}", { time: date(schedule.next_run_at) }) : t("Schedule paused. You can still check manually.")}</p>}
    </div>}
  </section>;
}
