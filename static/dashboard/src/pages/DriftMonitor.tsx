import { FilterX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from '../app/router';
import { useSnapshot } from '../app/store';
import { SeverityBadge, StatusBadge } from '../components/ui/badges';
import { Button, SearchInput, Segmented, Select } from '../components/ui/primitives';
import { EmptyState, NoSourcesState } from '../components/ui/states';
import { hasSources, isActive, SEVERITY_ORDER } from '../domain/selectors';
import type { Drift, Severity } from '../domain/types';
import { cx, formatDateTime, timeAgo } from '../lib/format';
import { DriftDetail } from './DriftDetail';
import { CATEGORY } from './labels';

type SevFilter = 'all' | Severity;
type StatusFilter = 'active' | 'all' | Drift['status'];
type Sort = 'severity' | 'newest' | 'oldest';


export function DriftMonitor({ selectedId }: { selectedId?: string }) {
  const s = useSnapshot();
  const [q, setQ] = useState('');
  const [sev, setSev] = useState<SevFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('active');
  const [project, setProject] = useState('all');
  const [sort, setSort] = useState<Sort>('severity');

  const base = useMemo(
    () => s.drifts.filter((d) => (status === 'all' ? true : status === 'active' ? isActive(d) : d.status === status) && (project === 'all' || d.project === project)),
    [s.drifts, status, project],
  );

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return base
      .filter((d) => sev === 'all' || d.severity === sev)
      .filter((d) => !term || [d.key, d.title, d.requirement.source.title, d.implementation.source.key, ...d.impactedIssueKeys].join(' ').toLowerCase().includes(term))
      .sort((a, b) => {
        if (sort === 'newest') return b.detectedAt.localeCompare(a.detectedAt);
        if (sort === 'oldest') return a.detectedAt.localeCompare(b.detectedAt);
        return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.detectedAt.localeCompare(a.detectedAt);
      });
  }, [base, q, sev, sort]);

  const count = (v: SevFilter) => base.filter((d) => v === 'all' || d.severity === v).length;
  const filtered = q || sev !== 'all' || status !== 'active' || project !== 'all';
  const clear = () => { setQ(''); setSev('all'); setStatus('active'); setProject('all'); };

  const selected = rows.find((d) => d.id === selectedId || d.key === selectedId)?.id ?? selectedId ?? rows[0]?.id;

  return (
    <div className={cx('inbox', selectedId && 'has-selection')}>
      <section className="inbox__list" aria-label="Drifts">
        <div className="inbox__head">
          <div className="inbox__title">
            <h1>Drifts</h1>
            <span className="t-3 small" aria-live="polite">{rows.length} {rows.length === 1 ? 'drift' : 'drifts'}</span>
          </div>
          <SearchInput label="Search drifts" value={q} onChange={setQ} placeholder="Search key, title, issue or page" />
          <Segmented
            label="Severity"
            value={sev}
            onChange={setSev}
            options={[
              { value: 'all', label: 'All', count: count('all') },
              { value: 'critical', label: 'Critical', count: count('critical') },
              { value: 'warning', label: 'Warning', count: count('warning') },
              { value: 'info', label: 'Info', count: count('info') },
            ]}
          />
          <div className="inbox__filters">
            <Select label="Status" value={status} onChange={setStatus} options={[
              { value: 'active', label: 'Active' }, { value: 'all', label: 'All' }, { value: 'open', label: 'Open' },
              { value: 'acknowledged', label: 'Acknowledged' }, { value: 'resolving', label: 'Resolving' }, { value: 'resolved', label: 'Resolved' }, { value: 'dismissed', label: 'Dismissed' },
            ]} />
            <Select label="Project" value={project} onChange={setProject} options={[{ value: 'all', label: 'All' }, ...s.projects.map((p) => ({ value: p.key, label: p.key }))]} />
            <Select label="Sort" value={sort} onChange={setSort} options={[{ value: 'severity', label: 'Severity' }, { value: 'newest', label: 'Newest' }, { value: 'oldest', label: 'Oldest' }]} />
            {filtered && <Button size="sm" variant="ghost" icon={<FilterX size={13} />} onClick={clear}>Clear</Button>}
          </div>
        </div>

        {rows.length === 0 && !filtered && !hasSources(s) ? (
          <NoSourcesState what="drifts" />
        ) : rows.length === 0 ? (
          <EmptyState
            title={filtered ? 'No drifts match these filters' : 'No active drifts'}
            description={filtered ? 'Adjust the filters or clear them to see everything.' : 'Requirements and implementation are aligned across watched projects.'}
            action={filtered ? <Button size="sm" onClick={clear}>Clear filters</Button> : undefined}
          />
        ) : (
          <ul className="inbox__rows">
            {rows.map((d) => (
              <li key={d.id}>
                <Link to={`/drifts/${d.id}`} className={cx('inbox__row', d.id === selected && 'is-selected', `inbox__row--${d.severity}`)} aria-current={d.id === selected ? 'true' : undefined}>
                  <span className="inbox__meta">
                    <SeverityBadge severity={d.severity} />
                    <span className="mono t-2">{d.implementation.source.key}</span>
                    <time dateTime={d.detectedAt} title={formatDateTime(d.detectedAt)} className="t-3 inbox__time">{timeAgo(d.detectedAt)}</time>
                  </span>
                  <span className="inbox__row-title">{d.title}</span>
                  <span className="inbox__sub t-3"><span className="mono">{d.key}</span> · {CATEGORY[d.category]} · <StatusBadge status={d.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="inbox__pane" aria-label="Selected drift">
        {selected ? (
          <DriftDetail id={selected} embedded position={rows.findIndex((d) => d.id === selected) + 1 || undefined} total={rows.length} />
        ) : (
          <div className="inbox__empty t-3">Select a drift to read its story.</div>
        )}
      </section>
    </div>
  );
}
