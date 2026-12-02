import { ArrowRight, Users } from 'lucide-react';
import { Link, navigate } from '../app/router';
import { useSnapshot } from '../app/store';
import { ProvenanceTag, SeverityBadge, SourceChip } from '../components/ui/badges';
import { Bar, Card, CardHeader, PageHeader, Select } from '../components/ui/primitives';
import { EmptyState, NoSourcesState } from '../components/ui/states';
import { hasSources, impactFor, isActive, SEVERITY_ORDER } from '../domain/selectors';
import { cx } from '../lib/format';

export function ImpactAnalysis({ id }: { id?: string }) {
  const s = useSnapshot();
  const candidates = [...s.drifts].filter((d) => isActive(d) || d.id === id).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const drift = s.drifts.find((d) => d.id === id) ?? candidates[0];

  if (!drift) {
    return (
      <div className="page">
        <PageHeader eyebrow="SYNTRA Impact" title="Impact Analysis" />
        <Card>{hasSources(s) ? <EmptyState title="No active drifts" description="Impact analysis runs for each open drift." /> : <NoSourcesState what="drifts to analyse" />}</Card>
      </div>
    );
  }

  const r = impactFor(s, drift);
  const direct = r.issues.filter((i) => i.relation === 'direct').length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="SYNTRA Impact"
        title="Impact Analysis"
        description="What a drift touches: issues, teams, requirements and decisions — traced through links and dependencies."
        actions={
          <Select
            label="Drift"
            value={drift.id}
            onChange={(v) => navigate(`/impact/${v}`)}
            options={candidates.map((d) => ({ value: d.id, label: `${d.key} · ${d.title.slice(0, 48)}${d.title.length > 48 ? '…' : ''}` }))}
          />
        }
      />

      <Card className="impact-hero" aria-labelledby="impact-title">
        <div className="impact-hero__main">
          <div className="detail-head__meta"><SeverityBadge severity={drift.severity} /><span className="mono t-2">{drift.key}</span></div>
          <h2 id="impact-title" className="impact-hero__title">{drift.title}</h2>
          <div className="flow">
            <SourceChip source={drift.requirement.source} showTitle={false} />
            <ArrowRight size={12} className="t-3" aria-hidden />
            <SourceChip source={drift.implementation.source} showTitle={false} />
          </div>
        </div>
        <dl className="impact-hero__stats">
          <div><dt>Issues</dt><dd>{r.issues.length}</dd><span className="t-3">{direct} direct · {r.issues.length - direct} dependent</span></div>
          <div><dt>Teams</dt><dd>{r.teams.length}</dd></div>
          <div><dt>Requirements</dt><dd>{r.requirements.length}</dd></div>
          <div><dt>Decisions</dt><dd>{r.decisions.length}</dd></div>
        </dl>
      </Card>

      <div className="grid grid--2-1">
        <Card className="card--flush" aria-labelledby="issues-h">
          <div className="card__pad"><CardHeader id="issues-h" title="Affected issues" subtitle="Linked issues plus one hop of dependents" actions={<ProvenanceTag provenance="verified" />} /></div>
          <table className="table">
            <thead><tr><th scope="col">Issue</th><th scope="col">Relation</th><th scope="col">Status</th><th scope="col">Team</th><th scope="col" className="num">Points</th></tr></thead>
            <tbody>
              {r.issues.map(({ issue, relation, via }) => (
                <tr key={issue.key}>
                  <td data-label="Issue" className="cell-main">
                    <span className="cell-title"><span className="mono">{issue.key}</span> {issue.summary}</span>
                    <span className="cell-sub">{issue.type} · {issue.assignee}</span>
                  </td>
                  <td data-label="Relation"><span className={cx('tag', relation === 'direct' ? 'tag--strong' : '')}>{relation === 'direct' ? 'Direct' : `Depends on ${via}`}</span></td>
                  <td data-label="Status"><span className={cx('jira-status', `jira-status--${issue.status.replace(/\s/g, '').toLowerCase()}`)}>{issue.status}</span></td>
                  <td data-label="Team" className="t-2">{issue.team}</td>
                  <td data-label="Points" className="num">{issue.storyPoints ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card aria-labelledby="risk-h">
          <CardHeader id="risk-h" title="Risk assessment" subtitle="Rule-based score from the factors below" actions={<ProvenanceTag provenance="verified" />} />
          <div className={cx('risk', `risk--${r.risk.level}`)}>
            <span className="risk__score">{r.risk.score}</span>
            <span className="risk__level">{r.risk.level} risk</span>
          </div>
          <Bar value={r.risk.score / 100} tone={r.risk.level === 'high' ? 'critical' : r.risk.level === 'medium' ? 'warning' : 'accent'} label={`Risk score ${r.risk.score} of 100`} />
          <ul className="factors">
            {r.risk.factors.map((f) => (
              <li key={f.label}><span className="factors__label">{f.label}<span className="t-3">{f.detail}</span></span><span className="factors__pts">+{f.points}</span></li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid--3">
        <Card aria-labelledby="teams-h">
          <CardHeader id="teams-h" title="Affected teams" />
          <ul className="teams">
            {r.teams.map((t) => (
              <li key={t.name} className="teams__item">
                <span className="teams__icon" aria-hidden><Users size={14} /></span>
                <div>
                  <p className="teams__name">{t.name}</p>
                  <p className="t-3 small">Lead: {t.lead} · {t.points} pts</p>
                  <p className="teams__issues mono">{t.issues.join(', ')}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card aria-labelledby="reqs-h">
          <CardHeader id="reqs-h" title="Related requirements" />
          {r.requirements.length === 0 ? <p className="t-3 small">No linked requirements.</p> : (
            <ul className="plain-list">
              {r.requirements.map((q) => (
                <li key={q.id}><span className="mono t-3">{q.id}</span> {q.title} <span className={cx('tag', q.status === 'drifting' ? 'tag--critical' : q.status === 'untracked' ? undefined : 'tag--ok')}>{q.status}</span></li>
              ))}
            </ul>
          )}
          <div className="card__links">{r.pages.map((p) => <SourceChip key={p.id} source={{ kind: 'confluence', key: p.id, title: p.title, version: `v${p.version}` }} />)}</div>
        </Card>
        <Card aria-labelledby="dec-h">
          <CardHeader id="dec-h" title="Connected decisions" />
          {r.decisions.length === 0 ? <p className="t-3 small">No recorded decisions linked to this drift.</p> : (
            <ul className="plain-list">
              {r.decisions.map((d) => (
                <li key={d.id}><SourceChip source={{ kind: 'decision', key: d.id, title: d.title }} showTitle={false} /><p className="small">{d.title}</p><p className="t-3 small">{d.summary}</p></li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="page-foot">
        <Link to={`/drifts/${drift.id}`} className="link">Open drift detail</Link>
        {drift.resolutionId && <Link to={`/resolution/${drift.resolutionId}`} className="btn btn--primary btn--md">Review resolution <ArrowRight size={14} aria-hidden /></Link>}
      </div>
    </div>
  );
}
