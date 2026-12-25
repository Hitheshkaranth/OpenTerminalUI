import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, extractApiErrorMessage } from "../../api/base";
import { downloadBlob } from "../../lib/downloadJson";
import { t as tr, useT } from "../../i18n";
import { ExperimentCharts, type ExperimentResults } from "./ExperimentCharts";
import { formatDate as fmtDate } from "../../i18n/format";

type Experiment = { id: string; title: string; symbol: string; sha256: string; created_at: string; mode?: string; strategy?: string };
type FrozenBar = { date: string; available_at: string | null; open: number; high: number; low: number; close: number; volume: number };
type Readiness = { bars: number; first_date: string; last_date: string; missing_availability: number; late_availability: number;
  exploratory_eligible: boolean; point_in_time_eligible: boolean; point_in_time_blockers: string[]; data_sha256: string };
type Results = ExperimentResults;
type Membership = { universe_name: string; effective_from: string; effective_until?: string | null; available_at: string; source_url: string };
type Delisting = { effective_at: string; available_at: string; source_url: string };
type ExperimentSnapshot = {
  id: string; sha256: string; data_sha256: string; created_at: string;
  request: { title: string; symbol: string; provider: string; data_version: string; adjustment_policy: string;
    as_of: string; train_end: string; validation_start: string; short_window: number; long_window: number;
    fee_bps: number; slippage_bps: number; bars: FrozenBar[]; mode?: string; strategy?: string; raw_source_sha256?: string;
    historical_memberships?: Membership[]; delisting?: Delisting | null };
  instrument_history?: { membership_evidence: { universe_name: string; bars_effectively_in_universe: number; bars_with_membership_known_at_decision: number }[] };
  results: Results; limitations?: string[];
};
type Replay = { id: string; matches: boolean; results: Results; provider_requests: number };
const percent = (value?: number) => typeof value === "number" && Number.isFinite(value)
  ? new Intl.NumberFormat(undefined, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
  : tr("Not recorded");
const timestamp = (value?: string) => value ? value.replace("T", " ").replace(/(?:\.000)?(?:Z|\+00:00)$/, " UTC") : tr("Not recorded");

function ResultTable({ results, caption }: { results: Results; caption: string }) {
  const t = useT();
  return <div className="mt-3 overflow-x-auto rounded border border-terminal-border">
    <table className="w-full text-sm">
      <caption className="px-3 py-3 text-left font-semibold">{t(caption)}</caption>
      <thead className="border-y border-terminal-border bg-terminal-panel"><tr>
        <th scope="col" className="px-3 py-2 text-left font-medium">{t("Period")}</th>
        {["Total return", "Maximum drawdown", "Executed trades", "Price bars"].map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 text-right font-medium">{t(label)}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-terminal-border">{(["training", "validation"] as const).map((period) => {
        const result = results[period];
        return <tr key={period}><th scope="row" className="px-3 py-3 text-left font-medium">{period === "training" ? t("Training") : t("Validation")}</th>
          <td className="px-3 py-3 text-right tabular-nums">{percent(result?.total_return)}</td>
          <td className="px-3 py-3 text-right tabular-nums">{percent(result?.max_drawdown)}</td>
          <td className="px-3 py-3 text-right tabular-nums">{result?.trades?.length ?? t("Not recorded")}</td>
          <td className="px-3 py-3 text-right tabular-nums">{result?.bars ?? t("Not recorded")}</td></tr>;
      })}</tbody>
    </table>
  </div>;
}

function SavedResults({ snapshot, replay }: { snapshot: ExperimentSnapshot; replay?: Replay }) {
  const t = useT();
  const request = snapshot.request;
  const first = request.bars?.[0]?.date;
  const last = request.bars?.[request.bars.length - 1]?.date;
  return <div className="mt-4 border-t border-terminal-border pt-4">
    <h4 className="text-base font-semibold">{request.title}</h4>
    <p className="mt-1 text-sm text-terminal-muted">{request.symbol} · {request.strategy === "buy_hold" ? t("Buy and hold") : `${request.strategy === "ema_crossover" ? t("Exponential moving-average crossover") : t("Simple moving-average crossover")} (${request.short_window} / ${request.long_window})`}</p>
    <p className="mt-2 text-sm font-medium">{request.mode === "exploratory" ? t("Exploratory: historical availability is not established.") : t("Point-in-time checked against supplied availability timestamps.")}</p>
    <ExperimentCharts key={snapshot.id} results={snapshot.results} />
    <ResultTable results={snapshot.results} caption="Saved training and validation results" />
    <p className="mt-2 max-w-prose text-xs text-terminal-muted">{t("Returns include the saved fees and slippage. Executed trades count individual buys and sells, not completed round trips. Validation uses fixed parameters and a separate starting portfolio.")}</p>
    {replay && <p role="status" className="mt-3 text-sm">{replay.matches ? t("Replay matched the saved results.") : t("Replay differs from the saved results. Compare the recomputed values below.")} {t("Provider requests: {count}.", { count: replay.provider_requests })}</p>}
    {replay && !replay.matches && <ResultTable results={replay.results} caption="Recomputed replay results" />}
    <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {[
        ["Data source", request.provider], ["Source version", request.data_version],
        ["Data known by", timestamp(request.as_of)], ["Price adjustment", request.adjustment_policy.replace(/_/g, " ")],
        ["Frozen data range", t("{start} to {end}", { start: timestamp(first), end: timestamp(last) })],
        ["Training ends", timestamp(request.train_end)], ["Validation starts", timestamp(request.validation_start)],
        ["Simulation costs", t("{fee} bps fees + {slippage} bps slippage", { fee: request.fee_bps, slippage: request.slippage_bps })],
      ].map(([label, value]) => <div key={label}><dt className="text-xs text-terminal-muted">{t(label)}</dt><dd className="mt-1 break-words">{value || t("Not recorded")}</dd></div>)}
    </dl>
    <details className="mt-4 text-sm"><summary className="cursor-pointer rounded py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-terminal-accent">{t("Snapshot provenance and limitations")}</summary>
      <dl className="space-y-2 py-2 text-xs"><div><dt>{t("Experiment SHA-256")}</dt><dd className="break-all">{snapshot.sha256}</dd></div><div><dt>{t("Price data SHA-256")}</dt><dd className="break-all">{snapshot.data_sha256}</dd></div></dl>
      {request.raw_source_sha256 && <p className="break-all text-xs">{t("Uploaded CSV SHA-256:")} {request.raw_source_sha256}</p>}
      {snapshot.instrument_history?.membership_evidence.map((membership, index) => <p className="mt-2 text-sm" key={`${membership.universe_name}-${index}`}>{membership.universe_name}: {t("{bars} bars within the supplied membership dates; membership was known at {known} decision timestamps. Membership is retained as evidence and does not select the strategy universe.", { bars: membership.bars_effectively_in_universe, known: membership.bars_with_membership_known_at_decision })}</p>)}
      {request.delisting && <p className="mt-2 text-sm">{t("Delisted: {date} · Source known {known}.", { date: timestamp(request.delisting.effective_at), known: timestamp(request.delisting.available_at) })} <a className="underline" href={request.delisting.source_url} target="_blank" rel="noreferrer">{t("Delisting source")}</a></p>}
      <ul className="list-disc space-y-1 pl-5 text-sm">{snapshot.limitations?.map((text) => <li key={text}>{text}</li>)}</ul>
    </details>
  </div>;
}

export function experimentError(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (!Array.isArray(detail)) return extractApiErrorMessage(error, tr("Experiment failed."));
  const rows = new Set<number>();
  const messages = new Set<string>();
  for (const entry of detail) {
    if (!entry || typeof entry !== "object") continue;
    const issue = entry as { loc?: unknown[]; msg?: string };
    const barIndex = Array.isArray(issue.loc) ? issue.loc.indexOf("bars") : -1;
    const row = barIndex >= 0 ? issue.loc?.[barIndex + 1] : undefined;
    if (typeof row === "number") rows.add(row);
    if (typeof issue.msg === "string") messages.add(issue.msg.replace(/^Value error, /, "").slice(0, 200));
  }
  const summary = Array.from(messages).slice(0, 3).join("; ");
  const availability = Array.from(messages).some((message) => message.includes("not available at its decision timestamp"));
  return `${rows.size ? `${rows.size === 1 ? tr("1 price-bar row needs attention.") : tr("{count} price-bar rows need attention.", { count: rows.size })} ` : `${tr("Check experiment inputs.")} `}${summary || tr("Some fields are invalid.")}${messages.size > 3 ? ` ${tr("({count} more validation issues.)", { count: messages.size - 3 })}` : ""}${availability ? ` ${tr("Each available_at must be at or before date, the completed bar’s decision time. Verify both timestamps with your source; do not guess missing publication times.")}` : ""}`;
}

export function parseFrozenBars(csv: string, allowUnknownAvailability = false): FrozenBar[] {
  const rows = csv.trim().split(/\r?\n/).filter((line) => line.trim());
  const headers = rows.shift()?.split(",").map((s) => s.trim().toLowerCase()) || [];
  const all = ["date", "available_at", "open", "high", "low", "close", "volume"];
  const required = allowUnknownAvailability ? all.filter((key) => key !== "available_at") : all;
  if (!required.every((h) => headers.includes(h))) throw new Error(tr("CSV columns required: {columns}", { columns: required.join(", ") }));
  if (rows.length < 10 || rows.length > 20000) throw new Error(tr("Provide between 10 and 20,000 price bars."));
  return rows.map((line, index) => {
    const values = line.split(",").map((s) => s.trim());
    const row = Object.fromEntries(all.map((key) => [key, values[headers.indexOf(key)]]));
    const validTime = (value: string) => /(?:[zZ]|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
    if (!row.date || !validTime(row.date) || ((!allowUnknownAvailability || row.available_at) && (!row.available_at || !validTime(row.available_at)))) throw new Error(tr("Row {row}: timestamps must include a timezone.", { row: index + 2 }));
    const numbers = Object.fromEntries(all.slice(2).map((key) => [key, row[key] === "" || row[key] === undefined ? NaN : Number(row[key])]));
    if (Object.values(numbers).some((n) => !Number.isFinite(n))) throw new Error(tr("Row {row}: price or volume is missing or invalid.", { row: index + 2 }));
    return { date: row.date, available_at: row.available_at || null, ...numbers } as FrozenBar;
  });
}

export function ResearchExperiments({ dossierId, symbol }: { dossierId: string; symbol: string }) {
  const t = useT();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["research-experiments", dossierId], queryFn: async () => (await api.get<{ items: Experiment[] }>("/research/experiments", { params: { dossier_id: dossierId } })).data.items });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replay, setReplay] = useState<Replay>();
  const snapshot = useQuery({ queryKey: ["research-experiment", dossierId, selectedId], enabled: Boolean(selectedId), staleTime: Infinity,
    queryFn: async () => (await api.get<ExperimentSnapshot>(`/research/experiments/${encodeURIComponent(selectedId!)}`)).data });
  const selectSnapshot = (data: ExperimentSnapshot) => {
    client.setQueryData(["research-experiment", dossierId, data.id], data);
    setSelectedId(data.id);
  };
  const [bars, setBars] = useState<FrozenBar[]>([]);
  const [readiness, setReadiness] = useState<Readiness>();
  const [checking, setChecking] = useState(false);
  const [rawHash, setRawHash] = useState<string>();
  const [history, setHistory] = useState({ universe_name: "", member_from: "", member_until: "", membership_available: "", membership_source: "", delisted_at: "", delisting_available: "", delisting_source: "" });
  const [form, setForm] = useState({ title: `${symbol} moving-average experiment`, provider: "", data_version: "", adjustment_policy: "raw", as_of: "", train_end: "", validation_start: "", short_window: 20, long_window: 50, fee_bps: 5, slippage_bps: 5, mode: "point_in_time", strategy: "sma_crossover" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const act = async (fn: () => Promise<void>) => { setBusy(true); setNotice(""); try { await fn(); } catch (e) { setNotice(experimentError(e)); } finally { setBusy(false); } };
  const input = "block w-full rounded border border-terminal-border bg-terminal-bg p-2 text-sm";
  const utcEnd = (date: string) => `${date}T23:59:59Z`;
  const eligible = readiness && (form.mode === "exploratory" ? readiness.exploratory_eligible : readiness.point_in_time_eligible);
  return <section className="mt-6 border-t border-terminal-border pt-5" style={{ fontFamily: "var(--ot-font-ui)" }}><h3 className="font-semibold">{t("Reproducible experiments")}</h3><p className="mt-1 text-sm text-terminal-muted">{t("Check your dataset, freeze a strategy and its costs, then replay without fetching new data.")}</p>
    {notice && <p role="status" className="my-3 text-sm">{notice}</p>}
    {query.isError && <p role="alert" className="text-sm">{t("Unable to load experiments.")}</p>}
    {query.isPending && <p role="status" className="py-3 text-sm text-terminal-muted">{t("Loading saved experiments…")}</p>}
    {query.data?.length === 0 && <p className="py-3 text-sm text-terminal-muted">{t("Create an experiment to compare training and validation on frozen price data.")}</p>}
    <ul className="divide-y divide-terminal-border">{query.data?.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div><strong>{item.title}</strong><p className="text-xs text-terminal-muted">{t("Saved {date}", { date: fmtDate(new Date(item.created_at)) })} · {item.mode === "exploratory" ? t("Exploratory") : t("Point-in-time checked")}</p></div><div className="flex flex-wrap gap-2">
      <button disabled={busy} aria-label={t("View results for {title}", { title: item.title })} aria-pressed={selectedId === item.id} className="rounded border border-terminal-border p-2 hover:bg-terminal-panel focus-visible:outline focus-visible:outline-2 focus-visible:outline-terminal-accent" onClick={() => { setSelectedId(item.id); setReplay(undefined); }}>{t("View results")}</button>
      <button disabled={busy} className="rounded border border-terminal-border p-2" onClick={() => void act(async () => { setSelectedId(item.id); setReplay(undefined); const { data } = await api.post<Replay>(`/research/experiments/${item.id}/replay`); const saved = (await api.get<ExperimentSnapshot>(`/research/experiments/${item.id}`)).data; selectSnapshot(saved); setReplay(data); })}>{t("Replay experiment")}</button>
      <button disabled={busy} className="rounded border border-terminal-border p-2" onClick={() => void act(async () => downloadBlob((await api.get<Blob>(`/research/experiments/${item.id}`, { responseType: "blob" })).data, `${symbol}-experiment.json`))}>{t("Export experiment")}</button>
    </div></li>)}</ul>
    {selectedId && snapshot.isPending && <div role="status" className="mt-4 border-t border-terminal-border py-4 text-sm">{t("Loading saved results and source details…")}</div>}
    {selectedId && snapshot.isError && <div role="alert" className="mt-4 py-3 text-sm"><p>{t("Unable to load this experiment’s saved results.")}</p><button className="mt-2 rounded border border-terminal-border px-3 py-2" onClick={() => void snapshot.refetch()}>{t("Retry results")}</button></div>}
    {snapshot.data && <SavedResults snapshot={snapshot.data} replay={replay?.id === snapshot.data.id ? replay : undefined} />}
    <details className="mt-3 rounded border border-terminal-border p-3"><summary className="cursor-pointer text-sm">{t("Create frozen-data experiment")}</summary><form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); void act(async () => {
      if (!eligible || checking) throw new Error(t("Check the dataset and select an eligible experiment mode first."));
      const asOf = new Date(Math.min(new Date(utcEnd(form.as_of)).getTime(), Date.now())).toISOString();
      const memberships = history.universe_name ? [{ universe_name: history.universe_name, effective_from: `${history.member_from}T00:00:00Z`, effective_until: history.member_until ? `${history.member_until}T00:00:00Z` : null, available_at: utcEnd(history.membership_available), source_url: history.membership_source }] : [];
      const delisting = history.delisted_at ? { effective_at: `${history.delisted_at}T00:00:00Z`, available_at: utcEnd(history.delisting_available), source_url: history.delisting_source } : null;
      const { data } = await api.post<ExperimentSnapshot>("/research/experiments", { ...form, historical_memberships: memberships, delisting, raw_source_sha256: rawHash, dossier_id: dossierId, symbol, bars, as_of: asOf, train_end: utcEnd(form.train_end), validation_start: `${form.validation_start}T00:00:00Z` });
      selectSnapshot(data); setReplay(undefined);
      await client.invalidateQueries({ queryKey: ["research-experiments", dossierId] }); setNotice(t("Experiment saved with separate training and validation results."));
    }); }}>
      <label className="block text-sm">{t("Price bars CSV")}<input required disabled={checking || busy} type="file" accept=".csv,text/csv" className={input} onChange={async (event) => {
        const file = event.target.files?.[0]; setBars([]); setReadiness(undefined); setRawHash(undefined); if (!file) return;
        setChecking(true); setNotice("");
        try {
          if (file.size > 8_000_000) throw new Error(t("CSV must be smaller than 8 MB."));
          const csv = await file.text(); const parsed = parseFrozenBars(csv, true);
          if (globalThis.crypto?.subtle && file.arrayBuffer) { const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer()); setRawHash(Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")); }
          const { data } = await api.post<Readiness>("/research/experiments/preflight", { bars: parsed });
          setBars(parsed); setReadiness(data);
        } catch (error) { setNotice(experimentError(error)); } finally { setChecking(false); }
      }} /></label>
      <p className="text-xs text-terminal-muted">{t("Columns: date, open, high, low, close, volume, plus available_at when your source provides it. Timestamps require a timezone. Missing publication times remain unknown.")}</p>
      {checking && <p role="status" className="py-3 text-sm">{t("Checking dataset readiness…")}</p>}
      {readiness && <section aria-label={t("Dataset readiness")} className="space-y-2 border-y border-terminal-border py-4 text-sm">
        <h4 className="font-semibold">{t("Dataset readiness")}</h4>
        <p>{t("{bars} bars", { bars: readiness.bars })} · {t("{start} to {end}", { start: timestamp(readiness.first_date), end: timestamp(readiness.last_date) })}</p>
        <p>{t("Availability: {missing} unknown, {late} after the decision time.", { missing: readiness.missing_availability, late: readiness.late_availability })}</p>
        <p>{t("Missing trading sessions: not checked without an exchange calendar. Price adjustments are declared below, not independently verified.")}</p>
        <p>{t("Historical universe membership and delisted-security coverage: not verified for this single-instrument dataset.")}</p>
        {readiness.point_in_time_blockers.length > 0 && <ul className="list-disc pl-5">{readiness.point_in_time_blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
        <fieldset className="space-y-2 pt-2"><legend className="font-medium">{t("Experiment mode")}</legend>
          <label className="flex items-start gap-2"><input type="radio" name={`experiment-mode-${dossierId}`} value="point_in_time" checked={form.mode === "point_in_time"} disabled={!readiness.point_in_time_eligible} onChange={() => setForm({ ...form, mode: "point_in_time" })} /><span>{t("Point-in-time checked")}<span className="block text-xs text-terminal-muted">{t("Requires availability at or before every decision time. Source timestamps remain caller supplied.")}</span></span></label>
          <label className="flex items-start gap-2"><input type="radio" name={`experiment-mode-${dossierId}`} value="exploratory" checked={form.mode === "exploratory"} disabled={!readiness.exploratory_eligible} onChange={() => setForm({ ...form, mode: "exploratory" })} /><span>{t("Exploratory")}<span className="block text-xs text-terminal-muted">{t("Uses available historical prices; does not establish historical availability.")}</span></span></label>
        </fieldset>
      </section>}
      <fieldset disabled={!eligible || checking || busy} className="grid gap-3 sm:grid-cols-2 disabled:opacity-60">
        <legend className="pb-3 text-sm font-medium">{t("Strategy and provenance")}</legend>
        <label className="text-sm">{t("Strategy")}<select className={input} value={form.strategy} onChange={(e) => setForm({ ...form, strategy: e.target.value })}><option value="sma_crossover">{t("Simple moving-average crossover")}</option><option value="ema_crossover">{t("Exponential moving-average crossover")}</option><option value="buy_hold">{t("Buy and hold")}</option></select></label>
        {([['title', 'Experiment title'], ['provider', 'Data source'], ['data_version', 'Source version or snapshot ID']] as const).map(([key, label]) => <label key={key} className="text-sm">{t(label)}<input required className={input} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}
        <label className="text-sm">{t("Price adjustment")}<select aria-label={t("Price adjustment")} className={input} value={form.adjustment_policy} onChange={(e) => setForm({ ...form, adjustment_policy: e.target.value })}><option value="raw">{t("Raw prices")}</option><option value="split_adjusted">{t("Split adjusted")}</option><option value="total_return_adjusted">{t("Total return adjusted")}</option></select></label>
        {([['as_of', 'Data known by (UTC)'], ['train_end', 'Training ends (UTC)'], ['validation_start', 'Validation starts (UTC)']] as const).map(([key, label]) => <label key={key} className="text-sm">{t(label)}<input required type="date" className={input} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}
        {([['short_window', 'Short moving average'], ['long_window', 'Long moving average'], ['fee_bps', 'Fees (basis points)'], ['slippage_bps', 'Slippage (basis points)']] as const).filter(([key]) => form.strategy !== "buy_hold" || !key.includes("window")).map(([key, label]) => <label key={key} className="text-sm">{t(label)}<input required type="number" min={key.includes("window") ? 1 : 0} max={key === "short_window" ? 500 : 1000} className={input} value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} /></label>)}
        <details className="sm:col-span-2"><summary className="cursor-pointer py-2 text-sm">{t("Add historical membership or delisting evidence")}</summary>
          <p className="my-2 text-xs text-terminal-muted">{t("Optional source evidence for this instrument. Membership does not filter trades or establish complete historical universe coverage. Dates use UTC; source availability is conservatively recorded at day end.")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{t("Historical universe name")}<input className={input} value={history.universe_name} onChange={(e) => setHistory({ ...history, universe_name: e.target.value })} placeholder={t("For example, an index name")} /></label>
            {([['member_from', 'Member from (inclusive)'], ['member_until', 'Member until (exclusive)'], ['membership_available', 'Membership source known on']] as const).map(([key, label]) => <label key={key} className="text-sm">{t(label)}<input type="date" required={Boolean(history.universe_name) && key !== 'member_until'} className={input} value={history[key]} onChange={(e) => setHistory({ ...history, [key]: e.target.value })} /></label>)}
            <label className="text-sm">{t("Membership source URL")}<input type="url" required={Boolean(history.universe_name)} className={input} value={history.membership_source} onChange={(e) => setHistory({ ...history, membership_source: e.target.value })} /></label>
            <label className="text-sm">{t("Delisted from (UTC)")}<input type="date" className={input} value={history.delisted_at} onChange={(e) => setHistory({ ...history, delisted_at: e.target.value })} /></label>
            <label className="text-sm">{t("Delisting source known on")}<input type="date" required={Boolean(history.delisted_at)} className={input} value={history.delisting_available} onChange={(e) => setHistory({ ...history, delisting_available: e.target.value })} /></label>
            <label className="text-sm">{t("Delisting source URL")}<input type="url" required={Boolean(history.delisted_at)} className={input} value={history.delisting_source} onChange={(e) => setHistory({ ...history, delisting_source: e.target.value })} /></label>
          </div>
        </details>
      </fieldset>
      <button disabled={busy || checking || !eligible} className="rounded border border-terminal-border px-3 py-2 text-sm">{busy ? t("Running…") : t("Freeze and test {count} bars", { count: bars.length })}</button>
    </form></details>
  </section>;
}
