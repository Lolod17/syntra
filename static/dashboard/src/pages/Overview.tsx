import { AlertOctagon, AlertTriangle, ArrowUpRight, CheckCircle2, Radar } from 'lucide-react';
import { Link } from '../app/router';
import { useSnapshot } from '../app/store';
import { TrendChart } from '../components/charts/TrendChart';
import { ProvenanceTag, SeverityBadge, SourceChip } from '../components/ui/badges';
import { Bar, Card, CardHeader, PageHeader } from '../components/ui/primitives';
import { EmptyState, NoSourcesState } from '../components/ui/states';
import { ActivityList } from './Activity';
import { hasSources, isActive, overviewStats, projectHealth, SEVERITY_ORDER } from '../domain/selectors';
import { cx, pct, timeAgo } from '../lib/format';

export function Overview() {
  const s = useSnapshot();
  const stats = overviewStats(s);
  const health = projectHealth(s);
  const latest = s.drifts
    .filter(isActive)
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.detectedAt.localeCompare(a.detectedAt))
    .slice(0, 3);
  const connected = hasSources(s);
  const last30 = s.trend.reduce((n, d) => n + d.critical + d.warning + d.info, 0);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Overview"
        title="Context health"
        description="Where requirements, documentation, decisions and delivery have drifted apart — across every watched project."
      />

      <div className="grid grid--stats">
        <StatTile label="Active drifts" value={stats.total} icon={<Radar size={15} />} to="/drifts" foot={`${last30} detections in 30 days`} />
        <StatTile label="Critical" value={stats.critical} icon={<AlertOctagon size={15} />} tone="critical" to="/drifts" foot="Need attention before release" />
        <StatTile label="Warnings" value={stats.warning} icon={<AlertTriangle size={15} />} tone="warning" to="/drifts" foot={`${stats.info} informational`} />
        <StatTile label="Aligned requirements" value={stats.tracked ? `${stats.aligned}/${stats.tracked}` : '—'} icon={<CheckCircle2 size={15} />} tone="accent" to="/graph" foot={stats.tracked ? `${pct(stats.alignment)} alignment${stats.untracked ? ` · ${stats.untracked} without Jira work` : ''}` : stats.requirements ? `${stats.requirements} requirements, none linked to Jira work` : 'No requirements extracted yet'} />
      </div>

      <div className="grid grid--2-1">
        <Card aria-labelledby="trend-h">
          <CardHeader id="trend-h" title="Detections" subtitle="New drifts per day, last 30 days" />
          <TrendChart data={s.trend} />
        </Card>

        <Card aria-labelledby="health-h">
          <CardHeader id="health-h" title="Project health" subtitle="Requirement alignment, weighted by open drift" />
          {!connected ? <NoSourcesState what="project health scores" /> : (
          <ul className="health">
            {health.map((h) => (
              <li key={h.project.key} className="health__row">
                <div className="health__top">
                  <span className="health__name"><span className="mono">{h.project.key}</span> {h.project.name}</span>
                  <span className={cx('health__score', `health__score--${h.band}`)}>{h.score}</span>
                </div>
                <Bar value={h.score / 100} tone={h.band === 'healthy' ? 'accent' : h.band === 'at-risk' ? 'warning' : 'critical'} label={`${h.project.name} health ${h.score} of 100`} />
                <div className="health__meta">
                  <span>{h.aligned}/{h.total} aligned</span>
                  {h.critical > 0 && <span className="t-critical">{h.critical} critical</span>}
                  {h.warning > 0 && <span className="t-warning">{h.warning} warning</span>}
                  <span className="health__band">{h.band.replace('-', ' ')}</span>
                </div>
              </li>
            ))}
          </ul>
          )}
        </Card>
      </div>

      <div className="grid grid--2-1">
        <Card aria-labelledby="insights-h">
          <CardHeader
            id="insights-h"
            title="Latest insights"
            subtitle="Highest-severity open drifts"
            actions={<Link to="/drifts" className="link">All drifts <ArrowUpRight size={13} aria-hidden /></Link>}
          />
          {latest.length === 0 && !connected ? (
            <NoSourcesState what="drifts" />
          ) : latest.length === 0 ? (
            <EmptyState title="Everything is aligned" description="No open drifts across watched projects." />
          ) : (
            <ul className="insights">
              {latest.map((d) => (
                <li key={d.id}>
                  <Link to={`/drifts/${d.id}`} className="insight">
                    <div className="insight__head">
                      <SeverityBadge severity={d.severity} />
                      <span className="mono t-3">{d.key}</span>
                      <span className="t-3 insight__time">{timeAgo(d.detectedAt)}</span>
                    </div>
                    <p className="insight__title">{d.title}</p>
                    <p className="insight__text">{d.explanation?.text ?? d.finding}</p>
                    <div className="insight__foot">
                      {d.explanation ? <ProvenanceTag provenance="ai_hypothesis" confidence={d.explanation.confidence} /> : <ProvenanceTag provenance="verified" />}
                      <SourceChip source={d.requirement.source} showTitle={false} />
                      <SourceChip source={d.implementation.source} showTitle={false} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card aria-labelledby="recent-h">
          <CardHeader id="recent-h" title="Recent activity" actions={<Link to="/activity" className="link">View all <ArrowUpRight size={13} aria-hidden /></Link>} />
          <ActivityList events={s.activity.slice(0, 6)} compact />
        </Card>
      </div>
    </div>
  );
}

function StatTile({ label, value, icon, foot, tone, to }: { label: string; value: number | string; icon: React.ReactNode; foot: string; tone?: 'critical' | 'warning' | 'accent'; to: string }) {
  return (
    <Link to={to} className={cx('stat art', `art--${tone ?? 'ink'}`, tone && `stat--${tone}`)}>
      <span className="stat__label"><span className="stat__icon" aria-hidden>{icon}</span>{label}</span>
      <span className="stat__value">{value}</span>
      <span className="stat__foot">{foot}</span>
    </Link>
  );
}
