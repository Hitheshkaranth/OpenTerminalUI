import { useState } from 'react';
import type { PortfolioImpact, ResearchInbox } from '../../api/researchInbox';
import { useT } from '../../i18n';
import './ResearchOverviewVisuals.css';

function CoverageBar({ label, value, total }: { label: string; value: number; total: number }) {
  const t = useT();
  const valid = Number.isFinite(value) && Number.isFinite(total) && total > 0 && value >= 0 && value <= total;
  return <div className="research-coverage-bar"><div><span>{t(label)}</span><strong>{valid ? `${value} / ${total}` : t('Not available')}</strong></div>
    <div className="research-coverage-track" role={valid ? 'meter' : undefined} aria-label={t(label)} aria-valuemin={valid ? 0 : undefined} aria-valuemax={valid ? total : undefined} aria-valuenow={valid ? value : undefined}>
      {valid && <span style={{ width: `${value / total * 100}%` }} />}
    </div></div>;
}

export function InboxCoverageVisual({ coverage }: { coverage: ResearchInbox['coverage'] }) {
  const t = useT();
  return <figure className="research-overview-figure" aria-label={t("Research monitoring coverage")}>
    <figcaption>{t('Monitoring coverage')} <span>{t('Checked records, not a measure of evidence quality')}</span></figcaption>
    <div className="research-coverage-columns">
      <CoverageBar label="Dossiers checked at least once" value={coverage.checked} total={coverage.enabled} />
      <CoverageBar label="Companies evaluated in latest screen checks" value={coverage.screen_evaluated ?? 0} total={coverage.screen_requested ?? 0} />
    </div>
  </figure>;
}

export function PortfolioImpactVisual({ data, onInspect }: { data: PortfolioImpact; onInspect: (id: string) => void }) {
  const t = useT();
  const [mode, setMode] = useState<'count' | 'weight'>('count');
  const weightsAvailable = data.coverage.weights_complete && data.items.length > 0 && data.items.every(item => item.portfolio_weight_pct != null && Number.isFinite(item.portfolio_weight_pct) && item.portfolio_weight_pct >= 0 && item.portfolio_weight_pct <= 100);
  const useWeight = weightsAvailable && mode === 'weight';
  const sorted = [...data.items].sort((a, b) => (useWeight ? b.portfolio_weight_pct! - a.portfolio_weight_pct! : b.holding_count - a.holding_count));
  const max = useWeight ? 100 : Math.max(1, data.coverage.holdings, ...data.items.map(item => item.holding_count));
  return <figure className="research-overview-figure" aria-label={t("Portfolio relationship comparison")}>
    <figcaption>{t('Relationship concentration')} <span>{t('Each relationship is independent; holdings may appear in several rows.')}</span></figcaption>
    <CoverageBar label="Holdings with cited relationships" value={data.coverage.with_cited_relationships} total={data.coverage.holdings} />
    {data.items.length > 0 && <>
      <div className="research-visual-controls" role="group" aria-label={t("Relationship chart measure")}>
        <button type="button" aria-pressed={!useWeight} onClick={() => setMode('count')}>{t('Holding count')}</button>
        <button type="button" aria-pressed={useWeight} disabled={!weightsAvailable} onClick={() => setMode('weight')}>{t('Portfolio weight')}</button>
      </div>
      {!weightsAvailable && <p className="research-visual-note">{t('Showing holding counts. Complete comparable quotes are required to plot portfolio weights.')}</p>}
      <div className="research-concentration" aria-label={useWeight ? t('Quoted portfolio weights by relationship') : t('Holding counts by relationship')}>
        {sorted.map(group => {
          const value = useWeight ? group.portfolio_weight_pct! : group.holding_count;
          return <button type="button" key={group.id} className="research-concentration-row" onClick={() => onInspect(group.id)} aria-label={t('Inspect {name}: {value}', { name: group.name, value: useWeight ? t('{pct}% portfolio weight', { pct: value.toFixed(1) }) : value === 1 ? t('1 holding') : t('{count} holdings', { count: value }) })}>
            <span className="research-concentration-label">{group.name} <small>{group.kind.replace(/_/g, ' ')}</small></span>
            <span className="research-concentration-track" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, value / max * 100))}%` }} /></span>
            <strong>{useWeight ? `${value.toFixed(1)}%` : value === 1 ? t('1 holding') : t('{count} holdings', { count: value })}</strong>
          </button>;
        })}
      </div>
      <p className="research-visual-note">{t('Select a bar to inspect its evidence.')} {useWeight ? t('Scale: 0–100% of quoted holdings; this is not predicted loss.') : t('Scale: 0–{max} holdings; relationship counts include disclosed, inferred and user-defined links.', { max })}</p>
    </>}
  </figure>;
}

export function PortfolioRelationshipMatrix({ data }: { data: PortfolioImpact }) {
  const t = useT();
  const symbols = [...new Set(data.items.flatMap(item => item.holdings.map(h => h.symbol)))].sort();
  if (!symbols.length) return null;
  return <figure className="research-overview-figure" aria-label={t("Holdings relationship matrix")}>
    <figcaption>{t('Where holdings overlap')} <span>{t('D = disclosed · I = inferred · A = your assumption · ? = unverified · — = no recorded link')}</span></figcaption>
    <div className="research-matrix-scroll" tabIndex={0} role="region" aria-label={t("Scrollable holdings relationship table")}><table className="research-matrix">
      <thead><tr><th scope="col">{t('Relationship')}</th>{symbols.map(symbol => <th key={symbol} scope="col">{symbol}</th>)}</tr></thead>
      <tbody>{data.items.map(group => <tr key={group.id}><th scope="row">{group.name}<small>{group.kind}</small></th>{symbols.map(symbol => {
        const holding = group.holdings.find(h => h.symbol === symbol);
        const basis = holding?.basis;
        const code = !holding ? '—' : basis === 'disclosed' ? 'D' : basis === 'inferred' ? 'I' : basis === 'user_assumption' ? 'A' : '?';
        return <td key={symbol}><span className={`research-matrix-cell ${holding ? 'research-matrix-linked' : ''}`} aria-label={`${symbol}: ${basis?.replace(/_/g, ' ') || t('no recorded link')}`} title={basis?.replace(/_/g, ' ') || t('No recorded link')}>{code}</span></td>;
      })}</tr>)}</tbody>
    </table></div>
  </figure>;
}
