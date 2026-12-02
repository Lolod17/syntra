import { BookOpen, Bot, Cpu, RefreshCw, RotateCcw, SquareCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSnapshot, useStore } from '../app/store';
import { Modal } from '../components/ui/Modal';
import { Button, Card, CardHeader, PageHeader, Segmented } from '../components/ui/primitives';
import type { ProjectOption } from '../data/contract';
import type { Settings as SettingsT, Snapshot } from '../domain/types';
import { cx, formatDateTime, timeAgo } from '../lib/format';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type Status = { label: string; tone: 'ok' | 'muted' | 'warn'; title?: string };

function integrations(s: Snapshot): { name: string; Icon: typeof Bot; desc: string; status: Status }[] {
  const sample = s.dataMode === 'sample';
  const sync = s.sync;
  const jira: Status = sample
    ? { label: 'Not connected · sample', tone: 'muted' }
    : sync?.counts
      ? { label: `Connected · ${plural(sync.counts.issues, 'issue')}`, tone: 'ok' }
      : { label: 'Connected · not read yet', tone: 'ok' };
  const confluence: Status = sample
    ? { label: 'Not connected · sample', tone: 'muted' }
    : sync?.confluenceConnected === false
      ? { label: 'Not connected', tone: 'warn', title: 'Ask a site admin to connect SYNTRA to Confluence in Atlassian Administration.' }
      : sync?.counts
        ? { label: `Connected · ${plural(sync.counts.pages + sync.counts.decisions, 'page')}`, tone: 'ok' }
        : { label: 'Not checked yet', tone: 'muted' };
  // The app can't see whether Rovo is activated on the site, so say what it needs.
  const rovo: Status = sample
    ? { label: 'Not connected · sample', tone: 'muted' }
    : { label: 'Installed · needs Rovo', tone: 'ok', title: 'Open Chat in Jira or Confluence and pick the SYNTRA agent. Rovo must be activated on this site.' };
  const ai: Status = sample
    ? { label: 'Not connected · sample', tone: 'muted' }
    : s.settings.aiExplanations
      ? { label: 'On · Forge LLM', tone: 'ok' }
      : { label: 'Off', tone: 'muted', title: 'Turn on AI explanations under Detection.' };
  return [
    { name: 'Jira', Icon: SquareCheck, desc: 'Reads issues, status and dependencies in watched projects.', status: jira },
    { name: 'Confluence', Icon: BookOpen, desc: 'Reads pages labelled as requirements or decisions, and their updates.', status: confluence },
    { name: 'Rovo agent & actions', Icon: Bot, desc: 'Ask SYNTRA about drift in Rovo chat. Read-only, with your own access.', status: rovo },
    { name: 'AI analysis', Icon: Cpu, desc: 'Explanations of drift on Forge LLMs, always labelled as hypotheses. Proposed fixes are rule-based.', status: ai },
  ];
}

const LABEL = /^[a-z0-9][a-z0-9_.-]{0,99}$/;
const SOURCE_FIELDS = ['watchedProjects', 'requirementLabel', 'decisionLabel'] as const;
const DETECTION_FIELDS = ['sensitivity', 'minConfidence', 'autoScan', 'aiExplanations'] as const;
type Field = keyof SettingsT;

export function Settings() {
  const s = useSnapshot();
  const { updateSettings, reset } = useStore();
  const [draft, setDraft] = useState<SettingsT>(s.settings);
  const [saving, setSaving] = useState<'sources' | 'detection' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const set = <K extends Field>(k: K, v: SettingsT[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const changed = (fields: readonly Field[]) => fields.filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(s.settings[k]));

  const save = async (group: 'sources' | 'detection', fields: readonly Field[]) => {
    setSaving(group);
    const patch = Object.fromEntries(changed(fields).map((k) => [k, draft[k]])) as Partial<SettingsT>;
    await updateSettings(patch);
    setSaving(null);
  };
  const discard = (fields: readonly Field[]) => setDraft((d) => ({ ...d, ...Object.fromEntries(fields.map((k) => [k, s.settings[k]])) }));

  return (
    <div className="page page--narrow">
      <PageHeader eyebrow="Workspace" title="Settings" description="Connections, sources, detection behaviour and data." />

      <Card aria-labelledby="int-h">
        <CardHeader id="int-h" title="Integrations" subtitle="SYNTRA runs on Atlassian Forge and reads only with the permissions granted at install." />
        <ul className="integrations">
          {integrations(s).map(({ name, Icon, desc, status }) => (
            <li key={name} className="integration">
              <span className="integration__icon" aria-hidden><Icon size={16} /></span>
              <div className="integration__body">
                <p className="integration__name">{name}</p>
                <p className="t-3 small">{desc}</p>
              </div>
              <span className={cx('pill', status.tone === 'ok' ? 'pill--live' : status.tone === 'warn' ? 'pill--sample' : 'pill--muted')} title={status.title}>{status.label}</span>
            </li>
          ))}
        </ul>
      </Card>

      {s.dataMode === 'live' && <SyncCard s={s} />}

      <Card aria-labelledby="src-h">
        <CardHeader id="src-h" title="Sources" subtitle="What SYNTRA reads. Changing these starts a fresh read." />
        <div className="form">
          <ProjectPicker value={draft.watchedProjects} onChange={(v) => set('watchedProjects', v)} />
          <LabelRow id="req-label" label="Requirements label" hint="Confluence pages with this label are read as requirements (PRDs, specs)." value={draft.requirementLabel} onChange={(v) => set('requirementLabel', v)} />
          <LabelRow id="dec-label" label="Decisions label" hint="Pages with this label are read as decision logs." value={draft.decisionLabel} onChange={(v) => set('decisionLabel', v)} />
        </div>
        {draft.requirementLabel === draft.decisionLabel && <p className="callout" role="alert">The two labels must differ.</p>}
        <FormFoot dirty={changed(SOURCE_FIELDS).length > 0} blocked={!LABEL.test(draft.requirementLabel) || !LABEL.test(draft.decisionLabel) || draft.requirementLabel === draft.decisionLabel} saving={saving === 'sources'} onDiscard={() => discard(SOURCE_FIELDS)} onSave={() => save('sources', SOURCE_FIELDS)} />
      </Card>

      <Card aria-labelledby="det-h">
        <CardHeader id="det-h" title="Detection" />
        <div className="form">
          <div className="form__row">
            <div><p className="form__label">Sensitivity</p><p className="t-3 small">How small a difference counts as drift.</p></div>
            <Segmented label="Sensitivity" value={draft.sensitivity} onChange={(v) => set('sensitivity', v)} options={[
              { value: 'conservative', label: 'Conservative' }, { value: 'balanced', label: 'Balanced' }, { value: 'aggressive', label: 'Aggressive' },
            ]} />
          </div>
          <div className="form__row">
            <div>
              <label className="form__label" htmlFor="minconf">Minimum AI confidence</label>
              <p className="t-3 small">AI explanations and resolutions below this are flagged for extra review.</p>
            </div>
            <div className="range">
              <input id="minconf" type="range" min={0.3} max={0.95} step={0.05} value={draft.minConfidence} onChange={(e) => set('minConfidence', Number(e.target.value))} />
              <output htmlFor="minconf" className="mono">{Math.round(draft.minConfidence * 100)}%</output>
            </div>
          </div>
          <ToggleRow label="Scan automatically" hint="Re-read hourly, and whenever a watched issue or labelled page changes." checked={draft.autoScan} onChange={(v) => set('autoScan', v)} />
          <ToggleRow label="AI explanations" hint="Forge LLMs explain open drifts. Explanations are hypotheses; drifts are found by rules either way." checked={draft.aiExplanations ?? true} onChange={(v) => set('aiExplanations', v)} />
          <ToggleRow label="Notify on critical drift" hint="Not available yet." checked={false} disabled onChange={() => {}} />
        </div>
        <FormFoot dirty={changed(DETECTION_FIELDS).length > 0} saving={saving === 'detection'} onDiscard={() => discard(DETECTION_FIELDS)} onSave={() => save('detection', DETECTION_FIELDS)} />
      </Card>

      <Card aria-labelledby="data-h">
        <CardHeader id="data-h" title="Data" />
        <div className="form__row">
          <div>
            <p className="form__label">Data source</p>
            <p className="t-3 small">
              {s.dataMode === 'sample'
                ? 'Sample workspace with fictional data, stored in this browser only.'
                : 'Live data from this site, kept in SYNTRA’s Forge storage. Only Atlassian account IDs are stored; names are looked up when you view them.'}
            </p>
          </div>
          <span className={cx('pill', s.dataMode === 'sample' ? 'pill--sample' : 'pill--live')}>{s.dataMode === 'sample' ? 'Sample data' : 'Live'}</span>
        </div>
        {s.dataMode === 'sample' && (
          <div className="form__row">
            <div><p className="form__label">Reset sample workspace</p><p className="t-3 small">Restore the original drifts, resolutions and activity.</p></div>
            <Button icon={<RotateCcw size={14} />} onClick={() => setConfirmReset(true)}>Reset</Button>
          </div>
        )}
      </Card>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset sample workspace?"
        description="Your approvals, status changes and settings in this sample workspace will be replaced with the original sample data."
        footer={<>
          <Button variant="ghost" onClick={() => setConfirmReset(false)}>Cancel</Button>
          <Button variant="danger" loading={resetting} onClick={async () => { setResetting(true); await reset(); setResetting(false); setConfirmReset(false); }}>Reset sample data</Button>
        </>}
      />
    </div>
  );
}

const SYNC_LABEL = { idle: 'Not run yet', queued: 'Queued', running: 'Reading…', succeeded: 'Up to date', failed: 'Failed' } as const;

function SyncCard({ s }: { s: Snapshot }) {
  const { runScan, scanning } = useStore();
  const sync = s.sync ?? { state: 'idle' as const };
  const busy = sync.state === 'queued' || sync.state === 'running';
  return (
    <Card aria-labelledby="sync-h">
      <CardHeader
        id="sync-h"
        title="Sync"
        subtitle="Full reads run on a background queue. Single issues and pages refresh when they change."
        actions={<Button size="sm" icon={<RefreshCw size={13} />} loading={scanning || busy} disabled={busy || s.settings.watchedProjects.length === 0} onClick={runScan}>{busy ? 'Syncing…' : 'Sync now'}</Button>}
      />
      <dl className="sync" aria-live="polite">
        <div><dt>Status</dt><dd><span className={cx('pill', sync.state === 'failed' ? 'pill--sample' : sync.state === 'succeeded' ? 'pill--live' : 'pill--muted')}>{SYNC_LABEL[sync.state]}</span></dd></div>
        <div><dt>Last finished</dt><dd>{sync.finishedAt ? <span title={formatDateTime(sync.finishedAt)}>{timeAgo(sync.finishedAt)}</span> : '—'}</dd></div>
        {sync.counts && (
          <div><dt>Read</dt><dd>{sync.counts.projects} projects · {sync.counts.issues} issues · {sync.counts.pages} requirement pages · {sync.counts.decisions} decision pages</dd></div>
        )}
        {s.detection && (
          <div><dt>Detection</dt><dd>{s.detection.requirements} requirements · {s.detection.compared} compared · {s.detection.drifting} drifting · {s.detection.untracked} without Jira work <span className="t-3">({timeAgo(s.detection.ranAt)})</span></dd></div>
        )}
      </dl>
      {s.settings.watchedProjects.length === 0 && <p className="callout">Choose at least one Jira project under Sources to start reading.</p>}
      {sync.message && <p className="callout">{sync.message}</p>}
      {sync.truncated?.map((t) => <p key={t} className="callout">Read limit: {t}.</p>)}
    </Card>
  );
}

function ProjectPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { listProjects } = useStore();
  const [options, setOptions] = useState<ProjectOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listProjects().then(
      (o) => live && setOptions(o),
      (e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load projects.'),
    );
    return () => { live = false; };
  }, [listProjects]);

  // Watched projects stay listed even if they are no longer visible, so they can be removed.
  const all: ProjectOption[] = [...(options ?? []), ...value.filter((k) => !options?.some((o) => o.key === k)).map((key) => ({ key, name: '(not visible to you)' }))];
  const toggle = (key: string) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  let body: ReactNode;
  if (error) body = <p className="t-critical small">{error}</p>;
  else if (!options) body = <p className="t-3 small">Loading projects…</p>;
  else if (all.length === 0) body = <p className="t-3 small">You can’t browse any Jira projects on this site.</p>;
  else
    body = (
      <div className="checks">
        {all.map((p) => (
          <label key={p.key} className="checkpill">
            <input type="checkbox" checked={value.includes(p.key)} onChange={() => toggle(p.key)} />
            <span><span className="mono">{p.key}</span> {p.name}</span>
          </label>
        ))}
      </div>
    );
  return (
    <fieldset className="form__row form__row--stack">
      <legend className="form__label">Watched Jira projects</legend>
      <p className="t-3 small">Only projects you can browse are listed. SYNTRA reads up to 300 recently updated issues per project.</p>
      {body}
    </fieldset>
  );
}

function LabelRow({ id, label, hint, value, onChange }: { id: string; label: string; hint: string; value: string; onChange: (v: string) => void }) {
  const valid = LABEL.test(value);
  return (
    <div className="form__row">
      <div>
        <label className="form__label" htmlFor={id}>{label}</label>
        <p className="t-3 small">{hint}</p>
        {!valid && <p className="t-critical small" id={`${id}-err`}>Use lowercase letters, numbers, dots, dashes or underscores.</p>}
      </div>
      <input id={id} className="text-input mono" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!valid} aria-describedby={valid ? undefined : `${id}-err`} spellCheck={false} autoComplete="off" maxLength={100} />
    </div>
  );
}

function FormFoot({ dirty, saving, onDiscard, onSave, blocked }: { dirty: boolean; saving: boolean; onDiscard: () => void; onSave: () => void; blocked?: boolean }) {
  return (
    <div className="form__foot">
      <Button variant="ghost" disabled={!dirty || saving} onClick={onDiscard}>Discard</Button>
      <Button variant="primary" disabled={!dirty || blocked} loading={saving} onClick={onSave}>Save changes</Button>
    </div>
  );
}

function ToggleRow({ label, hint, checked, onChange, disabled }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className={cx('form__row', disabled && 'is-disabled')}>
      <div><p className="form__label">{label}</p><p className="t-3 small">{hint}</p></div>
      <label className="toggle">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
        <span className="toggle__track" aria-hidden><span className="toggle__thumb" /></span>
      </label>
    </div>
  );
}
