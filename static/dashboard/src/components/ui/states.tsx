import { Link } from '../../app/router';
import { useSnapshot } from '../../app/store';
import { sourceCoverage } from '../../domain/selectors';
import { AlertTriangle, Inbox, Unplug, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './primitives';
import { cx } from '../../lib/format';

export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="state">
      <div className="state__icon">{icon ?? <Inbox size={18} aria-hidden />}</div>
      <p className="state__title">{title}</p>
      {description && <p className="state__desc">{description}</p>}
      {action}
    </div>
  );
}

/** For a workspace with nothing to compare yet. Never claims things are aligned. */
export function NoSourcesState({ what }: { what: string }) {
  const s = useSnapshot();
  if (sourceCoverage(s) === 'unextracted') {
    const pages = s.pages.filter((p) => p.kind !== 'decision').length;
    return (
      <EmptyState
        icon={<Unplug size={18} aria-hidden />}
        title="No requirements extracted yet"
        description={`SYNTRA has read ${s.sync?.counts?.issues ?? s.issues.length} Jira ${(s.sync?.counts?.issues ?? s.issues.length) === 1 ? 'issue' : 'issues'} and ${pages} requirement ${pages === 1 ? 'page' : 'pages'}, but no requirements have been extracted from them, so there are no ${what} to show yet.`}
      />
    );
  }
  return (
    <EmptyState
      icon={<Unplug size={18} aria-hidden />}
      title="No sources connected yet"
      description={`SYNTRA has not read any Jira issues or Confluence requirements on this site yet, so there are no ${what} to show.`}
      action={s.dataMode === 'live' ? <Link to="/settings" className="btn btn--secondary btn--sm">Choose sources</Link> : undefined}
    />
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state state--error" role="alert">
      <div className="state__icon"><AlertTriangle size={18} aria-hidden /></div>
      <p className="state__title">Something went wrong</p>
      <p className="state__desc">{message}</p>
      {onRetry && <Button icon={<RotateCw size={14} />} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cx('skeleton', className)} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading">
      <Skeleton className="skeleton--title" />
      <Skeleton className="skeleton--line" />
      <div className="grid grid--stats">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="skeleton--tile" />)}
      </div>
      <div className="grid grid--2-1">
        <Skeleton className="skeleton--panel" />
        <Skeleton className="skeleton--panel" />
      </div>
    </div>
  );
}
