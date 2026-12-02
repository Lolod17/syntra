import { ArrowLeft, ArrowRight, Check, Clock, Minus, Plus, RotateCcw, Sparkles, Target, Waypoints, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from '../app/router';
import { useSnapshot, useStore } from '../app/store';
import { ProvenanceTag, ResolutionStatusBadge, SeverityBadge, SourceChip, StatusBadge } from '../components/ui/badges';
import { Modal } from '../components/ui/Modal';
import { Bar, Button, Card, CardHeader } from '../components/ui/primitives';
import { EmptyState } from '../components/ui/states';
import { comparisonFor, impactFor, issueByKey } from '../domain/selectors';
import { normaliseItem } from '../domain/detect';
import type { DriftStatus, ScopeSnapshot } from '../domain/types';
import { cx, formatDateTime, pct, timeAgo } from '../lib/format';
import { CATEGORY } from './labels';
import { storyFor, type StoryStep } from '../domain/story';

export function DriftDetail({ id, embedded, position, total }: { id: string; embedded?: boolean; position?: number; total?: number }) {
  const s = useSnapshot();
  const { setDriftStatus, explainDrift } = useStore();
  const drift = s.drifts.find((d) => d.id === id || d.key === id);
  const [pending, setPending] = useState<DriftStatus | null>(null);
  const [dialog, setDialog] = useState<null | 'dismissed' | 'acknowledged'>(null);
  const [note, setNote] = useState('');
  const [explaining, setExplaining] = useState(false);

  if (!drift) {
    return (
      <div className={embedded ? 'story-pane' : 'page'}>
        <Card><EmptyState title="Drift not found" description={`No drift with id “${id}”. It may have been removed when sample data was reset.`} action={<Link to="/drifts" className="btn btn--secondary btn--md">Back to drifts</Link>} /></Card>
      </div>
    );
  }

  const cmp = comparisonFor(drift);
  const resolution = s.resolutions.find((r) => r.id === drift.resolutionId);
  const story = storyFor(s, drift, cmp.missing);
  const risk = impactFor(s, drift).risk;

  const change = async (status: DriftStatus, n?: string) => {
    setPending(status);
    const ok = await setDriftStatus(drift.id, status, n);
    setPending(null);
    if (ok) { setDialog(null); setNote(''); }
  };

  return (
    <div className={embedded ? 'story-pane' : 'page'}>
      <Link to="/drifts" className="back story-pane__back"><ArrowLeft size={14} aria-hidden /> All drifts</Link>

      <div className={cx('detail-head art', `art--${drift.severity}`)}>
        <div className="field-index">
          <span>SYNTRA / Drift notes</span>
          {position && total ? <span>{String(position).padStart(2, '0')} / {String(total).padStart(2, '0')}</span> : null}
        </div>
        <div className="detail-head__meta">
          <SeverityBadge severity={drift.severity} />
          <ProvenanceTag provenance="verified" />
          <span className="mono t-2">{drift.key}</span>
          <span className="t-3">·</span>
          <span className="t-2">{CATEGORY[drift.category]} drift</span>
          <span className="t-3">·</span>
          <span className="t-2">Detected <time dateTime={drift.detectedAt} title={formatDateTime(drift.detectedAt)}>{timeAgo(drift.detectedAt)}</time></span>
        </div>
        <h1 className="detail-head__title">{drift.title}</h1>
        <div className="detail-head__bar">
          <StatusBadge status={drift.status} />
          {drift.statusNote && <span className="t-2 detail-head__note">“{drift.statusNote}”</span>}
          <div className="detail-head__actions">
            {(drift.status === 'open') && (
              <Button size="sm" icon={<Clock size={14} />} onClick={() => setDialog('acknowledged')}>Acknowledge</Button>
            )}
            {(drift.status === 'open' || drift.status === 'acknowledged' || drift.status === 'resolving') && (
              <>
                <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={() => setDialog('dismissed')}>Dismiss</Button>
                <Button size="sm" icon={<Check size={14} />} loading={pending === 'resolved'} onClick={() => change('resolved')}>Mark resolved</Button>
              </>
            )}
            {(drift.status === 'resolved' || drift.status === 'dismissed') && (
              <Button size="sm" icon={<RotateCcw size={14} />} loading={pending === 'open'} onClick={() => change('open')}>Reopen</Button>
            )}
            {resolution && (
              <Link to={`/resolution/${resolution.id}`} className="btn btn--primary btn--sm">Review resolution <ArrowRight size={14} aria-hidden /></Link>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid--detail">
        <div className="stack">
          <Card aria-labelledby="story-h">
            <CardHeader id="story-h" title="How it happened" subtitle="Changes across Confluence and Jira, in the order they happened" actions={<ProvenanceTag provenance="verified" />} />
            <ol className="story">
              {story.steps.map((st) => <StoryItem key={st.id} step={st} />)}
              {story.next && (
                <li className="story__step story__step--next">
                  <span className="story__when">Next</span>
                  <p className="story__what">Proposed fix waiting for approval: <Link to={`/resolution/${story.next.id}`} className="link">{story.next.title}</Link></p>
                </li>
              )}
            </ol>
          </Card>

          <Card aria-labelledby="mismatch-h">
            <CardHeader id="mismatch-h" title="Detected mismatch" subtitle="Set comparison of scope items extracted from each source" actions={<ProvenanceTag provenance="verified" />} />
            <div className="compare">
              <ScopePanel label="Original requirement" snap={drift.requirement} highlight={new Set(cmp.missing.map(normaliseItem))} mark="missing" />
              <div className="compare__arrow" aria-hidden><ArrowRight size={16} /></div>
              <ScopePanel label="Current implementation scope" snap={drift.implementation} highlight={new Set(cmp.extra.map(normaliseItem))} mark="extra" />
            </div>
            <div className="mismatch">
              <div className="mismatch__col">
                <span className="mismatch__label">Missing from implementation</span>
                {cmp.missing.length ? cmp.missing.map((m) => <span key={m} className="diff diff--del"><Minus size={11} aria-hidden />{m}</span>) : <span className="t-3">None</span>}
              </div>
              <div className="mismatch__col">
                <span className="mismatch__label">Not in requirement</span>
                {cmp.extra.length ? cmp.extra.map((m) => <span key={m} className="diff diff--add"><Plus size={11} aria-hidden />{m}</span>) : <span className="t-3">None</span>}
              </div>
              <div className="mismatch__col mismatch__col--coverage">
                <span className="mismatch__label">Requirement coverage</span>
                <span className="mismatch__value">{pct(cmp.coverage)}</span>
                <Bar value={cmp.coverage} tone={cmp.coverage === 1 ? 'accent' : cmp.coverage >= 0.6 ? 'warning' : 'critical'} />
              </div>
            </div>
          </Card>

          {(drift.finding || drift.severityReasons?.length) && (
            <Card aria-labelledby="finding-h">
              <CardHeader id="finding-h" title="What SYNTRA found" subtitle="Rule-based comparison of the sources below" actions={<ProvenanceTag provenance="verified" />} />
              {drift.finding && <p className="prose">{drift.finding}</p>}
              {drift.severityReasons?.length ? (
                <ul className="reasons">
                  {drift.severityReasons.map((r) => <li key={r}>{r}</li>)}
                </ul>
              ) : null}
            </Card>
          )}

          {drift.explanation ? (
            <Card aria-labelledby="explain-h" className="card--hypothesis">
              <CardHeader
                id="explain-h"
                title="Why this may have happened"
                subtitle={`${drift.explanation.model ? `Written by ${drift.explanation.model}` : 'Generated'} ${timeAgo(drift.explanation.generatedAt)} · review before acting`}
                actions={<ProvenanceTag provenance="ai_hypothesis" confidence={drift.explanation.confidence} />}
              />
              <p className="prose">{drift.explanation.text}</p>
              {drift.explanation.confidence < s.settings.minConfidence && (
                <p className="callout">Below your {Math.round(s.settings.minConfidence * 100)}% confidence threshold. Treat this as a weak lead.</p>
              )}
            </Card>
          ) : s.dataMode === 'live' && drift.finding && s.settings.aiExplanations !== false ? (
            <Card aria-labelledby="explain-h" className="card--hypothesis">
              <CardHeader id="explain-h" title="Why this may have happened" subtitle="Optional. An AI hypothesis based only on the evidence below." actions={<ProvenanceTag provenance="ai_hypothesis" />} />
              <div className="explain-cta">
                <Button size="sm" icon={<Sparkles size={13} />} loading={explaining} onClick={async () => { setExplaining(true); await explainDrift(drift.id); setExplaining(false); }}>Explain with AI</Button>
                <span className="t-3 small">Sends this drift’s finding and quoted evidence to Forge LLMs.</span>
              </div>
            </Card>
          ) : null}

          <Card aria-labelledby="evidence-h">
            <CardHeader id="evidence-h" title="Evidence & sources" subtitle={`${drift.evidence.length} references`} />
            <ul className="evidence">
              {drift.evidence.map((e) => (
                <li key={e.id} className={cx('evidence__item', e.provenance === 'ai_hypothesis' && 'is-hypothesis')}>
                  <div className="evidence__head">
                    <SourceChip source={e.source} />
                    <ProvenanceTag provenance={e.provenance} />
                  </div>
                  <blockquote className="evidence__quote">{e.excerpt}</blockquote>
                  <p className="evidence__note">{e.note} <span className="t-3">· {[e.source.updatedBy, e.source.lastUpdated && timeAgo(e.source.lastUpdated)].filter(Boolean).join(', ')}</span></p>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <aside className="stack" aria-label="Risk, impact and resolution">
          <Card className="art art--ink risk-card" aria-labelledby="risk-h">
            <CardHeader id="risk-h" title="Risk" subtitle="Sum of named factors" actions={<Link to={`/impact/${drift.id}`} className="link">Details</Link>} />
            <p className="risk-big"><span>{risk.score}</span> / 100</p>
            <ul className="risk-factors">
              {risk.factors.map((f) => (
                <li key={f.label}><span>{f.label}<span className="t-3"> · {f.detail}</span></span><span className="mono">+{f.points}</span></li>
              ))}
            </ul>
          </Card>
          <Card aria-labelledby="impacted-h">
            <CardHeader id="impacted-h" title="Impacted tasks" subtitle={`${drift.impactedIssueKeys.length} Jira issues`} />
            <ul className="issue-list">
              {drift.impactedIssueKeys.map((k) => {
                const i = issueByKey(s, k);
                if (!i) return null;
                return (
                  <li key={k} className="issue-list__item">
                    <SourceChip source={{ kind: 'jira', key: i.key, title: i.summary }} showTitle={false} />
                    <span className="issue-list__title">{i.summary}</span>
                    <span className="issue-list__meta">{i.status} · {i.team}</span>
                  </li>
                );
              })}
            </ul>
            <div className="card__links">
              <Link to={`/impact/${drift.id}`} className="link"><Target size={13} aria-hidden /> Full impact analysis</Link>
              <Link to={`/graph?focus=${drift.implementation.source.key}`} className="link"><Waypoints size={13} aria-hidden /> Show in context graph</Link>
            </div>
          </Card>

          <Card aria-labelledby="suggest-h" className={cx(resolution?.provenance === 'ai_hypothesis' && 'card--hypothesis')}>
            <CardHeader id="suggest-h" title="Suggested resolution" actions={resolution && <ResolutionStatusBadge status={resolution.status} />} />
            {resolution ? (
              <>
                <p className="suggest__title">{resolution.title}</p>
                <p className="prose prose--sm">{resolution.rationale}</p>
                <div className="suggest__foot">
                  <ProvenanceTag provenance={resolution.provenance} confidence={resolution.provenance === 'ai_hypothesis' ? resolution.confidence : undefined} />
                  <span className="t-3">{resolution.changes.length} proposed changes</span>
                </div>
                <Link to={`/resolution/${resolution.id}`} className="btn btn--secondary btn--md btn--block">Review & approve <ArrowRight size={14} aria-hidden /></Link>
              </>
            ) : (
              <EmptyState title="No resolution proposed" description="Low-severity drift. Update the documentation or dismiss with a reason." />
            )}
          </Card>
        </aside>
      </div>

      <Modal
        open={dialog !== null}
        onClose={() => { setDialog(null); setNote(''); }}
        title={dialog === 'dismissed' ? `Dismiss ${drift.key}?` : `Acknowledge ${drift.key}`}
        description={dialog === 'dismissed' ? 'Dismissed drifts stop counting toward project health. A reason is required for the audit trail.' : 'Let the team know someone is looking into it. A note is optional.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => { setDialog(null); setNote(''); }}>Cancel</Button>
            <Button
              variant={dialog === 'dismissed' ? 'danger' : 'primary'}
              loading={pending === dialog}
              disabled={dialog === 'dismissed' && note.trim().length < 3}
              onClick={() => dialog && change(dialog, note.trim())}
            >
              {dialog === 'dismissed' ? 'Dismiss drift' : 'Acknowledge'}
            </Button>
          </>
        }
      >
        <label className="field">
          <span className="field__label">{dialog === 'dismissed' ? 'Reason' : 'Note (optional)'}</span>
          <textarea
            className="textarea"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={dialog === 'dismissed' ? 'e.g. Intentional phasing agreed with product' : 'e.g. Checking with the PM'}
            required={dialog === 'dismissed'}
          />
        </label>
      </Modal>
    </div>
  );
}

function ScopePanel({ label, snap, highlight, mark }: { label: string; snap: ScopeSnapshot; highlight: Set<string>; mark: 'missing' | 'extra' }) {
  return (
    <div className="scope">
      <div className="scope__head">
        <span className="scope__label">{label}</span>
        <SourceChip source={snap.source} showTitle={false} />
      </div>
      <p className="scope__statement">{snap.statement}</p>
      <ul className="scope__items">
        {snap.items.map((it) => {
          const hit = highlight.has(normaliseItem(it));
          return (
            <li key={it} className={cx('scope__item', hit && `is-${mark}`)}>
              {hit ? (mark === 'missing' ? <Minus size={12} aria-hidden /> : <Plus size={12} aria-hidden />) : <Check size={12} aria-hidden />}
              {it}
              {hit && <span className="sr-only">{mark === 'missing' ? ' (missing from implementation)' : ' (not in requirement)'}</span>}
            </li>
          );
        })}
      </ul>
      <p className="scope__meta">Updated by {snap.source.updatedBy} · {timeAgo(snap.source.lastUpdated)}</p>
    </div>
  );
}

const STEP_SOURCE: Record<StoryStep['kind'], string> = { jira: 'Jira', confluence: 'Confluence', decision: 'Decision', syntra: 'SYNTRA', person: 'Activity' };

function StoryItem({ step }: { step: StoryStep }) {
  return (
    <li className={cx('story__step', `story__step--${step.kind}`, step.highlight && 'is-highlight')}>
      <span className="story__when">
        <time dateTime={step.at}>{formatDateTime(step.at)}</time> · {STEP_SOURCE[step.kind]}
      </span>
      <p className="story__what">{step.title}{step.by && <span className="t-3"> · {step.by}</span>}</p>
      {step.quote && <blockquote className="story__quote">{step.quote}</blockquote>}
      {step.missing?.length ? (
        <p className="story__missing">{step.missing.map((m) => <span key={m} className="gap-tag">{m} — not found</span>)}</p>
      ) : null}
    </li>
  );
}
