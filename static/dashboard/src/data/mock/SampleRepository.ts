import { changeDriftStatus, decideResolution, sanitiseSettingsPatch, scanDrifts } from '../../domain/operations';
import type { ActivityEvent, DriftStatus, Settings, Snapshot } from '../../domain/types';
import type { ProjectOption } from '../contract';
import type { DecideResolutionInput, ScanResult, SyntraRepository } from '../repository';
import { buildSampleSnapshot } from './sampleData';

const STORAGE_KEY = 'syntra.sample.v2';
const LATENCY_MS = 280;

const wait = (ms = LATENCY_MS) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * In-browser repository over the fictional sample corpus.
 * Every mutation is real (state changes and is persisted locally), but
 * nothing is written to Jira or Confluence — this mode has no connection.
 */
export class SampleRepository implements SyntraRepository {
  readonly mode = 'sample' as const;
  private state: Snapshot | null = null;

  /** `?simulate=error` or `?simulate=empty` in the URL exercises error and empty states. */
  private simulate(kind: 'error' | 'empty') {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('simulate') === kind;
  }

  private read(): Snapshot {
    if (this.state) return this.state;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Snapshot;
        if (parsed.dataMode === 'sample' && !this.simulate('empty')) return (this.state = parsed);
      }
    } catch {
      /* corrupted or unavailable storage: fall through to fresh sample */
    }
    const fresh = buildSampleSnapshot();
    // `?simulate=empty`: a workspace with nothing ingested yet, to exercise empty states.
    if (this.simulate('empty')) {
      return (this.state = { ...fresh, projects: [], teams: [], issues: [], pages: [], requirements: [], decisions: [], drifts: [], resolutions: [], activity: [], trend: fresh.trend.map((t) => ({ ...t, critical: 0, warning: 0, info: 0 })) });
    }
    return (this.state = fresh);
  }

  private write(next: Snapshot): Snapshot {
    this.state = next;
    if (this.simulate('empty')) return structuredClone(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage full or blocked; keep in memory */
    }
    return structuredClone(next);
  }

  private log(s: Snapshot, e: Omit<ActivityEvent, 'id' | 'at' | 'actor'> & { actor?: ActivityEvent['actor'] }): ActivityEvent[] {
    const event: ActivityEvent = { id: uid(), at: now(), actor: e.actor ?? { name: s.currentUser.name, kind: 'user' }, ...e };
    return [event, ...s.activity];
  }

  async load(): Promise<Snapshot> {
    await wait(520);
    if (this.simulate('error')) throw new Error('Could not reach the SYNTRA service (simulated).');
    return structuredClone(this.read());
  }

  private meta(actor?: ActivityEvent['actor']) {
    const s = this.read();
    return { at: now(), eventId: uid(), actor: actor ?? { name: s.currentUser.name, kind: 'user' as const } };
  }

  async setDriftStatus(driftId: string, status: DriftStatus, note?: string): Promise<Snapshot> {
    await wait();
    const s = this.read();
    const current = s.drifts.find((d) => d.id === driftId);
    if (!current) throw new Error('Drift not found.');
    const { drift, event } = changeDriftStatus(current, status, note, this.meta());
    return this.write({ ...s, drifts: s.drifts.map((d) => (d.id === driftId ? drift : d)), activity: [event, ...s.activity] });
  }

  async decideResolution({ resolutionId, ...input }: DecideResolutionInput): Promise<Snapshot> {
    await wait(420);
    const s = this.read();
    const res = s.resolutions.find((r) => r.id === resolutionId);
    if (!res) throw new Error('Resolution not found.');
    const current = s.drifts.find((d) => d.id === res.driftId);
    if (!current) throw new Error('Drift not found.');
    const out = decideResolution(res, current, input, {
      ...this.meta(),
      syncNote: 'Sample mode: no changes were written to Jira or Confluence.',
    });
    return this.write({
      ...s,
      resolutions: s.resolutions.map((r) => (r.id === resolutionId ? out.resolution : r)),
      drifts: s.drifts.map((d) => (d.id === out.drift.id ? out.drift : d)),
      activity: [out.event, ...s.activity],
    });
  }

  /** Re-runs the deterministic comparator across every drift record. */
  async runScan(): Promise<{ snapshot: Snapshot; result: ScanResult }> {
    await wait(1100);
    const s = this.read();
    const result: ScanResult = { ...scanDrifts(s.drifts, s.requirements.length), state: 'completed' };
    const message = `Scan completed: ${result.checked} requirements checked, ${result.drifting} with scope differences, no new drift.`;
    const snapshot = this.write({
      ...s,
      lastScanAt: now(),
      activity: this.log(s, { type: 'scan.completed', message, actor: { name: 'SYNTRA', kind: 'syntra' } }),
    });
    return { snapshot, result };
  }

  async updateSettings(patch: Partial<Settings>): Promise<Snapshot> {
    await wait();
    const s = this.read();
    patch = sanitiseSettingsPatch(patch);
    return this.write({
      ...s,
      settings: { ...s.settings, ...patch },
      activity: this.log(s, { type: 'settings.updated', message: `Updated detection settings (${Object.keys(patch).join(', ')}).` }),
    });
  }

  async listProjects(): Promise<ProjectOption[]> {
    await wait();
    return this.read().projects.map((p) => ({ key: p.key, name: p.name }));
  }

  async explainDrift(): Promise<Snapshot> {
    await wait();
    // No model runs in the sample workspace; its explanations are written by hand and labelled sample data.
    throw new Error('AI explanations are written by Forge LLMs in the installed app. The sample workspace does not call a model.');
  }

  async retryResolution(): Promise<Snapshot> {
    await wait();
    throw new Error('The sample workspace does not write to Jira or Confluence.');
  }

  async reset(): Promise<Snapshot> {
    await wait();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    this.state = null;
    return structuredClone(this.read());
  }
}
