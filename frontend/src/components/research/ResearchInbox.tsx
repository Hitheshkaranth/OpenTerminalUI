import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchResearchInbox, reviewResearchEvent, type ResearchEvent, type ReviewBucket, type ReviewStatus } from '../../api/researchInbox';
import { extractApiErrorMessage } from '../../api/base';
import { useT } from '../../i18n';
import { EvidenceReviewPanel } from './EvidenceReviewPanel';
import './ResearchReview.css';
import { InboxCoverageVisual } from './ResearchOverviewVisuals';
import { formatDateTime as fmtDateTime } from "../../i18n/format";

const tabs: Array<[ReviewBucket, string]> = [['needs_review', 'Needs review'], ['upcoming', 'Upcoming'], ['reviewed', 'Reviewed']];
export function ResearchInbox() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const bucket = tabs.some(([key]) => key === params.get('review')) ? params.get('review') as ReviewBucket : 'needs_review';
  const selectedId = params.get('event');
  const [retained, setRetained] = useState<ResearchEvent | null>(null);
  const [undo, setUndo] = useState<{ id: string; status: ReviewStatus; until?: string } | null>(null);
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['research-inbox'], queryFn: fetchResearchInbox });
  const mutation = useMutation({ mutationFn: ({ id, status, until }: { id: string; status: ReviewStatus; until?: string }) => reviewResearchEvent(id, status, until), onSuccess: () => client.invalidateQueries({ queryKey: ['research-inbox'] }) });
  const event = selectedId ? query.data?.items.find(item => item.id === selectedId) ?? (retained?.id === selectedId ? retained : null) : null;
  function select(item: ResearchEvent | null) { const next = new URLSearchParams(params); if (item) next.set('event', item.id); else next.delete('event'); setRetained(item); mutation.reset(); setParams(next, { replace: true, preventScrollReset: true }); }
  function changeStatus(status: ReviewStatus) { if (!event) return; const previous = { id: event.id, status: event.status, until: event.snoozed_until ?? undefined }; mutation.mutate({ id: event.id, status, until: status === 'snoozed' ? new Date(Date.now() + 86400000).toISOString() : undefined }, { onSuccess: () => setUndo(previous) }); }
  const coverage = query.data?.coverage;
  const pendingChecks = !!coverage && (coverage.awaiting_check > 0 || (coverage.screen_awaiting_check ?? 0) > 0);
  const incomplete = !!coverage && (pendingChecks || !!coverage.source_fetch_issues?.length || (coverage.screen_failed ?? 0) > 0 || (coverage.screen_partial ?? 0) > 0 || (coverage.screen_overdue ?? 0) > 0 || (coverage.recently_checked !== undefined && coverage.recently_checked < coverage.enabled));
  const configured = !!coverage && (coverage.enabled > 0 || coverage.screen_schedules > 0);
  const emptyTitle = t(bucket === 'reviewed' ? 'No reviewed events yet' : bucket === 'upcoming' ? 'No upcoming reviews' : !configured ? 'Set up your first research monitor' : pendingChecks && !(coverage?.checked || coverage?.screen_checked) ? 'Waiting for your first checks' : incomplete ? 'No recorded changes; coverage is incomplete' : 'No recorded changes need review');
  return <section className="research-review" aria-label={t("Research review inbox")}>
    <div className="review-heading"><div><h2>{t('What changed?')}</h2><p>{t('Review the evidence behind your companies and saved screens.')}</p></div><button type="button" disabled={query.isFetching} onClick={() => query.refetch()}>{query.isFetching ? t('Refreshing…') : t('Refresh inbox')}</button></div>
    {query.isPending && <div className="review-loading" role="status">{t('Loading research changes…')}</div>}
    {query.isError && <p role="alert">{extractApiErrorMessage(query.error, t('Research changes could not be loaded.'))} <button onClick={() => query.refetch()}>{t('Retry')}</button></p>}
    {coverage && <div className="review-coverage"><p>{t('Previously checked {checked} of {enabled} enabled dossiers · {awaiting} awaiting first check · {disabled} monitoring off', { checked: coverage.checked, enabled: coverage.enabled, awaiting: coverage.awaiting_check, disabled: coverage.disabled })}</p>{coverage.recently_checked !== undefined && <p>{t('{count} dossiers checked in the last {minutes} minutes.', { count: coverage.recently_checked, minutes: coverage.check_freshness_minutes ?? 30 })}</p>}<p>{t('{schedules} screen schedules · {awaiting} awaiting first check · {failed} failed · {partial} with incomplete coverage · {overdue} overdue', { schedules: coverage.screen_schedules, awaiting: coverage.screen_awaiting_check ?? 0, failed: coverage.screen_failed ?? 0, partial: coverage.screen_partial ?? 0, overdue: coverage.screen_overdue ?? 0 })}</p>{(coverage.screen_checked ?? 0) > 0 && <p>{t('Latest screen results evaluated {evaluated} of {requested} requested company checks. Counts may include companies in more than one screen.', { evaluated: coverage.screen_evaluated ?? 0, requested: coverage.screen_requested ?? 0 })}</p>}<p>{coverage.scope ? t(coverage.scope) : null} {coverage.last_checked_at && t('Latest dossier check: {date}.', { date: fmtDateTime(new Date(coverage.last_checked_at)) })}</p>{!!coverage.source_fetch_issues?.length && <p>{t('Source coverage needs attention: {items}. Open each dossier for details.', { items: coverage.source_fetch_issues.map(s => `${s.symbol} (${s.status ?? t("awaiting first fetch")})`).join(", ") })}</p>}</div>}
    {coverage && <InboxCoverageVisual coverage={coverage} />}
    <nav className="review-tabs" aria-label={t("Review status")}>{tabs.map(([key, label]) => <button type="button" key={key} aria-pressed={bucket === key} onClick={() => { const next = new URLSearchParams(params); next.set('review', key); next.delete('event'); setParams(next, { replace: true, preventScrollReset: true }); }}>{t(label)} <span>{query.data?.counts[key] ?? 0}</span></button>)}</nav>
    {undo && <div className="review-undo" role="status">{t('Review status saved.')} <button disabled={mutation.isPending} onClick={() => mutation.mutate(undo, { onSuccess: () => setUndo(null) })}>{t('Undo')}</button></div>}
    {query.data && <ul className="review-queue">{query.data.items.filter(item => item.bucket === bucket).map(item => <li key={item.id}><button className="review-event" type="button" onClick={() => select(item)}><span className="review-symbol">{item.symbol}</span><span><strong>{item.title}</strong><span className="review-event-reason">{item.reason}</span></span><span className={`review-priority ${item.priority === 'high' ? 'review-priority-high' : ''}`}>{item.priority === 'high' ? t('Threshold breached') : item.kind.replace(/_/g, ' ')}</span><span className="review-event-action">{t('Review evidence →')}</span></button></li>)}</ul>}
    {query.data && !query.data.items.some(item => item.bucket === bucket) && <div className="review-empty"><h3>{emptyTitle}</h3><p>{bucket === 'needs_review' ? incomplete ? t('An empty queue does not establish that nothing changed. Run pending checks and resolve failed, stale or incomplete coverage.') : t('Create a dossier, add sourced observations and enable monitoring. Scheduled screens also feed this inbox.') : t('Your review history and scheduled earnings expectations will appear here.')}</p><Link to="/equity/research-dossiers">{t('Open research dossiers')}</Link><Link to="/equity/screener">{t('Open screener')}</Link></div>}
    <EvidenceReviewPanel event={event} onClose={() => select(null)} onReview={changeStatus} pending={mutation.isPending} error={mutation.isError ? extractApiErrorMessage(mutation.error, t('Could not save review status.')) : undefined}/>
  </section>;
}
