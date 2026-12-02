import { AlertTriangle, Check, CircleDot, Clock, DatabaseZap, RefreshCw, Settings2, Sparkles, X, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from '../app/router';
import { useSnapshot } from '../app/store';
import { Card, PageHeader, SearchInput, Segmented } from '../components/ui/primitives';
import { EmptyState } from '../components/ui/states';
import type { ActivityEvent, ActivityType } from '../domain/types';
import { cx, formatDate, formatDateTime, timeAgo } from '../lib/format';

const ICON: Record<ActivityType, React.ReactNode> = {
  'drift.detected': <CircleDot size={13} />,
  'drift.acknowledged': <Clock size={13} />,
  'drift.dismissed': <X size={13} />,
  'drift.reopened': <RotateCcw size={13} />,
  'drift.resolved': <Check size={13} />,
  'drift.explained': <Sparkles size={13} />,
  'resolution.proposed': <Sparkles size={13} />,
  'resolution.approved': <Check size={13} />,
  'resolution.rejected': <X size={13} />,
  'resolution.applied': <Check size={13} />,
  'scan.completed': <RefreshCw size={13} />,
  'sync.completed': <DatabaseZap size={13} />,
  'sync.failed': <AlertTriangle size={13} />,
  'settings.updated': <Settings2 size={13} />,
};

type Filter = 'all' | 'detection' | 'approval' | 'status' | 'system';
const GROUP: Record<ActivityType, Filter> = {
  'drift.detected': 'detection',
  'drift.explained': 'detection',
  'resolution.proposed': 'detection',
  'resolution.approved': 'approval',
  'resolution.rejected': 'approval',
  'resolution.applied': 'approval',
  'drift.acknowledged': 'status',
  'drift.dismissed': 'status',
  'drift.reopened': 'status',
  'drift.resolved': 'status',
  'scan.completed': 'system',
  'sync.completed': 'system',
  'sync.failed': 'system',
  'settings.updated': 'system',
};

export function ActivityList({ events, compact }: { events: ActivityEvent[]; compact?: boolean }) {
  if (events.length === 0) return <EmptyState title="No activity yet" description="Scans, status changes and approvals will be recorded here." />;
  return (
    <ol className={cx('timeline', compact && 'timeline--compact')}>
      {events.map((e) => (
        <li key={e.id} className={cx('timeline__item', `timeline__item--${e.type.split('.')[1]}`)}>
          <span className={cx('timeline__dot', e.actor.kind === 'syntra' && 'is-syntra')} aria-hidden>{ICON[e.type]}</span>
          <div className="timeline__body">
            <p className="timeline__msg">
              <strong>{e.actor.name}</strong> <span>{e.message}</span>
            </p>
            <p className="timeline__meta">
              <time dateTime={e.at} title={formatDateTime(e.at)}>{timeAgo(e.at)}</time>
              {!compact && e.driftId && <> · <Link to={`/drifts/${e.driftId}`} className="link">Open drift</Link></>}
              {!compact && e.resolutionId && <> · <Link to={`/resolution/${e.resolutionId}`} className="link">Open resolution</Link></>}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Activity() {
  const s = useSnapshot();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const filtered = useMemo(
    () => s.activity.filter((e) => (filter === 'all' || GROUP[e.type] === filter) && `${e.actor.name} ${e.message}`.toLowerCase().includes(q.trim().toLowerCase())),
    [s.activity, filter, q],
  );
  const byDay = useMemo(() => {
    const m = new Map<string, ActivityEvent[]>();
    for (const e of filtered) {
      const k = formatDate(e.at);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m];
  }, [filtered]);
  const count = (f: Filter) => s.activity.filter((e) => f === 'all' || GROUP[e.type] === f).length;

  return (
    <div className="page">
      <PageHeader eyebrow="Audit trail" title="Activity" description="Every detection, decision and approval, by SYNTRA and by people. Approvals are recorded before anything is synchronised." />
      <div className="toolbar">
        <SearchInput label="Search activity" value={q} onChange={setQ} placeholder="Search activity…" />
        <Segmented
          label="Activity type"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: count('all') },
            { value: 'detection', label: 'Detections', count: count('detection') },
            { value: 'approval', label: 'Approvals', count: count('approval') },
            { value: 'status', label: 'Status', count: count('status') },
            { value: 'system', label: 'System', count: count('system') },
          ]}
        />
      </div>
      {s.activity.length === 0 ? (
        <Card><EmptyState title="No activity yet" description="Scans, status changes and approvals will be recorded here." /></Card>
      ) : byDay.length === 0 ? (
        <Card><EmptyState title="No matching activity" description="Try a different filter or search term." /></Card>
      ) : (
        byDay.map(([day, events]) => (
          <Card key={day} aria-labelledby={`day-${day}`}>
            <h2 className="day-heading" id={`day-${day}`}>{day}</h2>
            <ActivityList events={events} />
          </Card>
        ))
      )}
    </div>
  );
}
