import type { Snapshot } from '../../domain/types';
import { Command, Monitor, Moon, RefreshCw, Sun } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useRoute } from '../../app/router';
import { useStore } from '../../app/store';
import { useTheme } from '../../app/theme';
import { overviewStats } from '../../domain/selectors';
import { cx, timeAgo } from '../../lib/format';
import { Logo } from '../ui/Logo';
import { Avatar, Button, Kbd } from '../ui/primitives';
import { ErrorState, PageSkeleton } from '../ui/states';
import { CommandPalette } from './CommandPalette';
import { NAV, navFor } from './nav';

/**
 * Top navigation shell. No sidebar: the drift inbox needs the full width,
 * and inside Jira the app already sits next to Jira's own sidebar.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const route = useRoute();
  const { state, scanning, runScan, reload } = useStore();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const theme = useTheme();
  const data = state.status === 'ready' ? state.data : null;
  const syncing = data?.sync?.state === 'queued' || data?.sync?.state === 'running';
  const stats = data ? overviewStats(data) : null;
  const current = navFor(route);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const badgeFor = (to: string) => {
    if (!stats) return null;
    if (to === '/drifts' && stats.total) return <span className={cx('nav__count', stats.critical > 0 && 'nav__count--critical')}>{stats.total}</span>;
    if (to === '/resolution' && stats.pendingApprovals) return <span className="nav__count">{stats.pendingApprovals}</span>;
    return null;
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="topnav">
        <Link to="/overview" className="topnav__brand" aria-label="SYNTRA overview"><Logo /></Link>

        <nav className="topnav__nav" aria-label="Primary">
          {NAV.map(({ to, label }) => {
            const active = current?.to === to;
            return (
              <Link key={to} to={to} className={cx('topnav__item', active && 'is-active')} aria-current={active ? 'page' : undefined}>
                {label}
                {badgeFor(to)}
              </Link>
            );
          })}
        </nav>

        <div className="topnav__right">
          {data?.dataMode === 'sample' && (
            <span className="pill pill--sample" title="Fictional data. Not connected to Jira or Confluence.">Sample data</span>
          )}
          {data?.dataMode === 'live' && <span className="pill pill--live" title={liveSummary(data)}>Live</span>}
          {data && (
            <span className="topnav__scan" aria-live="polite">
              {syncing ? 'Syncing…' : data.lastScanAt ? `Synced ${timeAgo(data.lastScanAt)}` : 'Not scanned yet'}
            </span>
          )}
          <button className="icon-btn" onClick={() => setPaletteOpen(true)} aria-label="Jump to (⌘K)" title="Jump to (⌘K)">
            <Command size={15} aria-hidden />
          </button>
          <ThemeButton {...theme} />
          <Button size="sm" variant="secondary" icon={<RefreshCw size={13} />} loading={scanning || syncing} onClick={runScan} disabled={!data}>
            {scanning || syncing ? 'Scanning…' : 'Run scan'}
          </Button>
          {data && (
            <span className="topnav__user" title={`${data.currentUser.name} · ${data.currentUser.role}`}>
              <Avatar name={data.currentUser.name} />
            </span>
          )}
        </div>
      </header>

      {data?.dataMode === 'sample' && (
        <p className="sample-strip" role="note">
          <strong>Sample workspace.</strong> Fictional data, not connected to Jira or Confluence.
          <span className="sample-strip__hint"><Kbd>⌘K</Kbd> to jump anywhere</span>
        </p>
      )}

      <main id="main" tabIndex={-1} className="main">
        {state.status === 'loading' && <PageSkeleton />}
        {state.status === 'error' && <div className="page"><ErrorState message={state.error} onRetry={reload} /></div>}
        {state.status === 'ready' && children}
      </main>

      {data && <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} snapshot={data} />}
    </div>
  );
}

const THEME_LABEL = { system: 'System', light: 'Light', dark: 'Dark' } as const;

function ThemeButton({ pref, mode, cycle }: ReturnType<typeof useTheme>) {
  const Icon = pref === 'system' ? Monitor : pref === 'dark' ? Moon : Sun;
  const label = `Theme: ${THEME_LABEL[pref]}${pref === 'system' ? ` (${mode})` : ''}. Click to change.`;
  return (
    <button className="icon-btn" onClick={cycle} aria-label={label} title={label}>
      <Icon size={15} aria-hidden />
    </button>
  );
}

function liveSummary(s: Snapshot): string {
  const c = s.sync?.counts;
  if (!c) return s.settings.watchedProjects.length ? 'Waiting for the first read of Jira and Confluence.' : 'Choose Jira projects and Confluence labels in Settings to start.';
  const conf = s.sync?.confluenceConnected === false ? ' Confluence is not connected.' : '';
  return `${c.issues} issues and ${c.pages + c.decisions} pages read from this site.${conf}`;
}
