import { AlertTriangle, ArrowRight, Check, ExternalLink, RotateCcw, ShieldAlert, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, navigate } from '../app/router';
import { useSnapshot, useStore } from '../app/store';
import { ProvenanceTag, ResolutionStatusBadge, SeverityBadge, SourceChip } from '../components/ui/badges';
import { Modal } from '../components/ui/Modal';
import { Button, Card, CardHeader, PageHeader, Segmented } from '../components/ui/primitives';
import { EmptyState, NoSourcesState } from '../components/ui/states';
import { hasSources } from '../domain/selectors';
import type { ChangeKind, ChangeResult, Resolution, ResolutionStatus } from '../domain/types';
import { openExternal } from '../lib/external';
import { cx, formatDateTime, timeAgo } from '../lib/format';

export function AIResolution({ id }: { id?: string }) {
  const s = useSnapshot();
  const [tab, setTab] = useState<ResolutionStatus>(() => s.resolutions.find((r) => r.id === id)?.status ?? 'proposed');
  const list = s.resolutions.filter((r) => r.status === tab);
  const selected = s.resolutions.find((r) => r.id === id) ?? list[0];
  const count = (st: ResolutionStatus) => s.resolutions.filter((r) => r.status === st).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="SYNTRA Resolve"
        title="AI Resolution"
        description="Proposed fixes for detected drift. Nothing is changed in Jira or Confluence until a person reviews and approves the specific changes."
      />
      <div className="toolbar">
        <Segmented label="Resolution status" value={tab} onChange={(v) => { setTab(v); navigate('/resolution'); }} options={[
          { value: 'proposed', label: 'Awaiting approval', count: count('proposed') },
          { value: 'approved', label: 'Approved', count: count('approved') },
          { value: 'rejected', label: 'Rejected', count: count('rejected') },
        ]} />
      </div>

      <div className="grid grid--master">
        <Card className="card--flush" aria-label="Resolutions">
          {s.resolutions.length === 0 && !hasSources(s) ? (
            <NoSourcesState what="proposed resolutions" />
          ) : list.length === 0 ? (
            <EmptyState title={tab === 'proposed' ? 'Inbox zero' : `No ${tab} resolutions`} description={tab === 'proposed' ? 'Every proposed resolution has been reviewed.' : undefined} />
          ) : (
            <ul className="master">
              {list.map((r) => {
                const d = s.drifts.find((x) => x.id === r.driftId)!;
                return (
                  <li key={r.id}>
                    <Link to={`/resolution/${r.id}`} className={cx('master__item', selected?.id === r.id && 'is-active')} aria-current={selected?.id === r.id ? 'true' : undefined}>
                      <div className="master__head"><SeverityBadge severity={d.severity} compact /><span className="mono t-3">{d.key}</span><span className="t-3 master__time">{timeAgo(r.generatedAt)}</span></div>
                      <p className="master__title">{r.title}</p>
                      <p className="t-3 small">{r.changes.length} changes · {r.confidence !== undefined ? `${Math.round(r.confidence * 100)}% confidence` : 'rule-based'}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {selected ? <ResolutionReview key={selected.id} resolution={selected} /> : <Card><EmptyState title="Select a resolution" /></Card>}
      </div>
    </div>
  );
}

function ResolutionReview({ resolution: r }: { resolution: Resolution }) {
  const s = useSnapshot();
  const { decideResolution, retryResolution } = useStore();
  const [retrying, setRetrying] = useState(false);
  const drift = s.drifts.find((d) => d.id === r.driftId)!;
  const editable = r.status === 'proposed';
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(r.status === 'proposed' ? r.changes.map((c) => c.id) : r.approvedChangeIds ?? []));
  const [dialog, setDialog] = useState<null | 'approve' | 'reject'>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const belowThreshold = r.confidence !== undefined && r.confidence < s.settings.minConfidence;
  const live = s.dataMode === 'live';
  const resultFor = (cid: string) => r.results?.find((x) => x.changeId === cid);

  useEffect(() => setNote(''), [dialog]);

  const chosenChanges = useMemo(() => r.changes.filter((c) => chosen.has(c.id)), [r.changes, chosen]);
  const toggle = (cid: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(cid)) next.delete(cid); else next.add(cid);
    return next;
  });

  const submit = async () => {
    if (!dialog) return;
    setBusy(true);
    const ok = await decideResolution({ resolutionId: r.id, decision: dialog === 'approve' ? 'approved' : 'rejected', approvedChangeIds: [...chosen], note: note.trim() });
    setBusy(false);
    if (ok) setDialog(null);
  };

  return (
    <div className="stack">
      <Card aria-labelledby="res-title" className={cx(r.provenance === 'ai_hypothesis' && 'card--hypothesis')}>
        <div className="res-head">
          <div className="detail-head__meta">
            <ResolutionStatusBadge status={r.status} />
            {r.provenance === 'ai_hypothesis' ? <ProvenanceTag provenance="ai_hypothesis" confidence={r.confidence} /> : <span className="tag" title="Built by rules from the verified drift; no AI involved">Rule-based proposal</span>}
          </div>
          <h2 id="res-title" className="res-head__title">{r.title}</h2>
          <Link to={`/drifts/${drift.id}`} className="res-head__drift"><SeverityBadge severity={drift.severity} compact /><span className="mono">{drift.key}</span> {drift.title} <ArrowRight size={12} aria-hidden /></Link>
        </div>
        <h3 className="label">Rationale</h3>
        <p className="prose">{r.rationale}</p>
        {belowThreshold && (
          <p className="callout callout--warning"><ShieldAlert size={14} aria-hidden /> Confidence is below your {Math.round(s.settings.minConfidence * 100)}% threshold. Confirm with the source owner before approving.</p>
        )}
        {r.status !== 'proposed' && (
          <p className="callout"><Check size={14} aria-hidden /> {r.status === 'approved' ? 'Approved' : 'Rejected'} by {r.decidedBy} · {r.decidedAt && formatDateTime(r.decidedAt)}{r.reviewerNote && ` — “${r.reviewerNote}”`}</p>
        )}
        {r.applyState && r.applyState !== 'applied' && (
          <div className="callout callout--warning apply-state">
            <AlertTriangle size={14} aria-hidden />
            <span>{r.applyState === 'applying' ? 'SYNTRA was applying these changes. If this doesn’t clear, retry.' : r.applyState === 'partial' ? 'Some approved changes could not be applied.' : 'The approved changes could not be applied.'}</span>
            <Button size="sm" icon={<RotateCcw size={13} />} loading={retrying} onClick={async () => { setRetrying(true); await retryResolution(r.id); setRetrying(false); }}>Retry</Button>
          </div>
        )}
        {r.applyState === 'applied' && <p className="callout"><Check size={14} aria-hidden /> All approved changes were written.</p>}
      </Card>

      <Card aria-labelledby="changes-h">
        <CardHeader id="changes-h" title="Proposed changes" subtitle={editable ? `${chosen.size} of ${r.changes.length} selected for approval` : `${r.approvedChangeIds?.length ?? 0} of ${r.changes.length} approved`} />
        <ul className="changes">
          {r.changes.map((c) => {
            const on = chosen.has(c.id);
            return (
              <li key={c.id} className={cx('change', !on && 'is-off')}>
                <div className="change__head">
                  <label className="check">
                    <input type="checkbox" checked={on} disabled={!editable} onChange={() => toggle(c.id)} aria-label={`Include change to ${c.target.key} ${c.field}`} />
                    <span className="check__box" aria-hidden><Check size={11} /></span>
                  </label>
                  <span className="tag">{KIND_LABEL[c.kind]}</span>
                  <SourceChip source={c.target} showTitle={c.kind === 'jira-update' || c.kind === 'jira-comment'} />
                  <span className="change__field">{c.field}</span>
                </div>
                <div className="diffbox">
                  {c.before && <div className="diffbox__row diffbox__row--del"><span className="diffbox__sign" aria-label="Current">−</span><pre>{c.before}</pre></div>}
                  <div className="diffbox__row diffbox__row--add"><span className="diffbox__sign" aria-label={c.before ? 'Proposed' : 'Added'}>+</span><pre>{c.after}</pre></div>
                </div>
                {resultFor(c.id) && <ChangeOutcome result={resultFor(c.id)!} />}
              </li>
            );
          })}
        </ul>
        {editable && (
          <div className="approve-bar">
            <p className="t-3 small">{live ? 'Approval writes only the selected changes, as you and with your Jira and Confluence permissions. SYNTRA only adds issues and comments; it never edits or deletes content.' : 'Approval records your decision. Sample workspace: nothing is written to Jira or Confluence.'}</p>
            <div className="approve-bar__actions">
              <Button variant="ghost" icon={<X size={14} />} onClick={() => setDialog('reject')}>Reject</Button>
              <Button variant="primary" icon={<Check size={14} />} disabled={chosen.size === 0} onClick={() => setDialog('approve')}>Approve {chosen.size} change{chosen.size === 1 ? '' : 's'}</Button>
            </div>
          </div>
        )}
      </Card>

      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={dialog === 'approve' ? `Approve ${chosenChanges.length} change${chosenChanges.length === 1 ? '' : 's'}?` : 'Reject this resolution?'}
        description={dialog === 'approve'
          ? (live ? 'SYNTRA will write exactly these changes as you, then record the outcome of each in the activity log.' : 'Your approval is recorded in the activity log. This is a sample workspace, so no changes are written to Jira or Confluence.')
          : 'The drift stays open. A reason helps SYNTRA propose better fixes.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant={dialog === 'approve' ? 'primary' : 'danger'} loading={busy} disabled={dialog === 'reject' && note.trim().length < 3} onClick={submit}>
              {dialog === 'approve' ? 'Confirm approval' : 'Reject resolution'}
            </Button>
          </>
        }
      >
        {dialog === 'approve' && (
          <ul className="confirm-list">
            {chosenChanges.map((c) => <li key={c.id}><SourceChip source={c.target} showTitle={false} /> <span className="t-2">{c.field}</span></li>)}
          </ul>
        )}
        <label className="field">
          <span className="field__label">{dialog === 'reject' ? 'Reason' : 'Note (optional)'}</span>
          <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={dialog === 'reject' ? 'e.g. Product decided to phase PayPal to v1.1' : 'e.g. Confirmed with Maya'} />
        </label>
      </Modal>
    </div>
  );
}

const KIND_LABEL: Record<ChangeKind, string> = {
  'jira-update': 'Jira update',
  'doc-update': 'Documentation update',
  'jira-comment': 'Jira comment',
  'jira-create': 'New Jira issue',
  'doc-comment': 'Page comment',
};

function ChangeOutcome({ result }: { result: ChangeResult }) {
  const ok = result.state === 'applied';
  return (
    <p className={cx('change__result', ok ? 'is-ok' : 'is-failed')}>
      {ok ? <Check size={13} aria-hidden /> : <AlertTriangle size={13} aria-hidden />}
      <span>{result.message}</span>
      {result.url && (
        <button type="button" className="link" onClick={() => openExternal(result.url!)}>
          Open <ExternalLink size={12} aria-hidden />
        </button>
      )}
    </p>
  );
}
