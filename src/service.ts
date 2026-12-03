/**
 * SYNTRA backend service. Resolvers, the sync consumer and triggers call it.
 * It reads and writes through the `Store` port. The state rules (status
 * changes, approvals, validation) live in the shared domain module, so the
 * sample workspace in the browser and the live Forge app behave the same.
 */
import { randomUUID } from 'node:crypto';
import type { ScanResult } from '../static/dashboard/src/data/repository';
import {
  changeDriftStatus,
  decideResolution,
  DomainError,
  sanitiseSettingsPatch,
  scanDrifts,
  trendFromDrifts,
  type ResolutionDecision,
} from '../static/dashboard/src/domain/operations';
import type {
  ActivityEvent,
  ConfluencePage,
  Decision,
  Drift,
  DriftStatus,
  JiraIssue,
  Project,
  Requirement,
  Resolution,
  DetectionStatus,
  Settings,
  Snapshot,
  SyncStatus,
  Team,
} from '../static/dashboard/src/domain/types';
import { applyViewerAccess, type ViewerAccess } from './access';
import type { SyncEngine } from './ingest/sync';
import { ACTIVITY_LIMIT, assertId, keys, SCHEMA_VERSION, type Meta } from './storage/keys';
import { MAX_WRITES_PER_COMMIT, writeAll, type Store, type Write } from './storage/store';
import { detect } from './detect/engine';
import { applyChanges, applyStateOf } from './resolve/apply';
import { planResolutions } from './resolve/propose';
import { PRIVACY_INTERVAL_MS, reportAndPurge, type ReportFn } from './privacy';
import type { ProductClient } from './ingest/client';
import { explainDrift as writeExplanation, ExplanationRejected, needsExplanation, type LlmClient } from './ai/explain';
import type { PageContent } from './ingest/confluence';
import type { IssueContent } from './ingest/jira';

export interface Viewer {
  accountId: string;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 'balanced',
  minConfidence: 0.6,
  autoScan: true,
  notifyOnCritical: false,
  watchedProjects: [],
  requirementLabel: 'syntra-requirements',
  decisionLabel: 'syntra-decision',
  aiExplanations: true,
};

/** Shown on approvals until approved-change sync ships. Nothing is written to Jira or Confluence yet. */
export const SYNC_PENDING_NOTE = 'Recorded only: SYNTRA does not write changes to Jira or Confluence yet.';
/** A queued or running sync older than this is treated as lost (e.g. the consumer timed out). */
export const SYNC_STALE_MS = 20 * 60 * 1000;
const SYNC_FIELDS: (keyof Settings)[] = ['watchedProjects', 'requirementLabel', 'decisionLabel'];

export interface ServiceOptions {
  clock?: () => Date;
  newId?: () => string;
  /** Viewer-scoped permission checks and display names. Omitted only in tests. */
  access?: ViewerAccess;
  /** Puts a full sync on the queue. */
  enqueueSync?: () => Promise<void>;
  /** Forge LLMs. Omitted means AI explanations are unavailable. */
  llm?: LlmClient;
  /** Writes approved changes as the calling user (asUser). Omitted means changes can't be applied. */
  writer?: ProductClient;
}

/** How long an apply run holds its lock. Longer than a resolver call can run. */
const APPLY_LOCK_SECONDS = 120;

/** Forge LLM usage is billed to the app developer, so calls are capped per installation per day. */
export const DAILY_AI_LIMIT = 100;
/** Explanations written automatically after each detection run. */
export const AUTO_EXPLAIN_PER_RUN = 5;

type State = Awaited<ReturnType<SyntraService['loadState']>>;

export class SyntraService {
  private readonly clock: () => Date;
  private readonly newId: () => string;

  constructor(
    private readonly store: Store,
    private readonly opts: ServiceOptions = {},
  ) {
    this.clock = opts.clock ?? (() => new Date());
    this.newId = opts.newId ?? (() => randomUUID());
  }

  // ── reads ────────────────────────────────────────────────────────────────

  async settings(): Promise<Settings> {
    return { ...DEFAULT_SETTINGS, ...(await this.store.get<Settings>(keys.settings)) };
  }

  async meta(): Promise<Meta> {
    return (await this.store.get<Meta>(keys.meta)) ?? { schemaVersion: SCHEMA_VERSION, lastScanAt: null };
  }

  private async loadState() {
    const p = keys.prefix;
    const [meta, settings, drifts, resolutions, activity, projects, teams, issues, pages, requirements, decisions] =
      await Promise.all([
        this.meta(),
        this.settings(),
        this.store.list<Drift>(p.drift),
        this.store.list<Resolution>(p.resolution),
        this.store.list<ActivityEvent>(p.activity),
        this.store.list<Project>(p.project),
        this.store.list<Team>(p.team),
        this.store.list<JiraIssue>(p.issue),
        this.store.list<ConfluencePage>(p.page),
        this.store.list<Requirement>(p.requirement),
        this.store.list<Decision>(p.decision),
      ]);
    return {
      meta,
      settings,
      drifts: drifts.sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)),
      resolutions,
      activity: activity.sort((a, b) => b.at.localeCompare(a.at)),
      projects: projects.sort((a, b) => a.key.localeCompare(b.key)),
      teams,
      issues: issues.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '')),
      pages,
      requirements,
      decisions,
    };
  }

  /** The snapshot for one viewer: filtered to what they can see, with display names resolved. */
  private async toSnapshot(state: State, viewer: Viewer): Promise<Snapshot> {
    const base: Snapshot = {
      dataMode: 'live',
      currentUser: { id: viewer.accountId, name: 'You', initials: 'ME', role: 'Atlassian user' },
      projects: state.projects,
      teams: state.teams,
      issues: relevantIssues(state),
      pages: state.pages.map((p) => ({ ...p, requirementIds: state.requirements.filter((r) => r.pageId === p.id).map((r) => r.id) })),
      requirements: state.requirements,
      decisions: state.decisions,
      drifts: state.drifts,
      resolutions: state.resolutions,
      activity: state.activity.slice(0, ACTIVITY_LIMIT),
      settings: state.settings,
      trend: trendFromDrifts(state.drifts, this.clock()),
      lastScanAt: state.meta.lastScanAt,
      sync: state.meta.sync ?? { state: 'idle' },
      detection: state.meta.detection,
    };
    if (!this.opts.access) return base;
    return applyViewerAccess(base, viewer.accountId, this.opts.access);
  }

  async snapshot(viewer: Viewer): Promise<Snapshot> {
    return this.toSnapshot(await this.loadState(), viewer);
  }

  // ── writes ───────────────────────────────────────────────────────────────

  private eventMeta(viewer: Viewer) {
    return {
      at: this.clock().toISOString(),
      eventId: this.newId(),
      actor: { name: 'Atlassian user', kind: 'user' as const, accountId: viewer.accountId },
    };
  }

  private syntraEvent(type: ActivityEvent['type'], message: string): ActivityEvent {
    return { id: this.newId(), at: this.clock().toISOString(), type, actor: { name: 'SYNTRA', kind: 'syntra' }, message };
  }

  /** Activity writes plus deletes of the oldest events beyond ACTIVITY_LIMIT. */
  private activityWrites(existing: ActivityEvent[], added: ActivityEvent[], budget: number): Write[] {
    const writes: Write[] = added.map((e) => ({ key: keys.activity(e.at, e.id), value: e }));
    const overflow = existing.length + added.length - ACTIVITY_LIMIT;
    if (overflow > 0) {
      const oldest = existing.slice(-overflow).slice(0, Math.max(0, budget - writes.length));
      for (const e of oldest) writes.push({ key: keys.activity(e.at, e.id), value: undefined });
    }
    return writes;
  }

  /**
   * Applies writes and returns the updated snapshot built in memory. KVS
   * queries are eventually consistent, so reading back right away could
   * return stale data.
   */
  private async commit(state: State, viewer: Viewer, writes: Write[], events: ActivityEvent[]): Promise<Snapshot> {
    await this.persist(state, writes, events);
    return this.toSnapshot({ ...state, activity: [...events, ...state.activity] }, viewer);
  }

  private async persist(state: Pick<State, 'activity'>, writes: Write[], events: ActivityEvent[]) {
    await this.store.commit([...writes, ...this.activityWrites(state.activity, events, MAX_WRITES_PER_COMMIT - writes.length)]);
  }

  async setDriftStatus(viewer: Viewer, driftId: unknown, status: DriftStatus, note: unknown): Promise<Snapshot> {
    const id = assertId(driftId, 'drift id');
    const state = await this.loadState();
    const current = state.drifts.find((d) => d.id === id);
    if (!current) throw new DomainError('Drift not found.');
    await this.assertCanSee(current);
    const { drift, event } = changeDriftStatus(current, status, note, this.eventMeta(viewer));
    state.drifts = state.drifts.map((d) => (d.id === id ? drift : d));
    return this.commit(state, viewer, [{ key: keys.drift(id), value: drift }], [event]);
  }

  /**
   * Approve or reject a proposal. Race-safe: the decision is claimed with an
   * atomic create-if-absent, so two reviewers can never both decide it.
   * Approved changes are then written as the approver (asUser).
   */
  async decideResolution(viewer: Viewer, resolutionId: unknown, input: ResolutionDecision): Promise<Snapshot> {
    const id = assertId(resolutionId, 'resolution id');
    // Strongly consistent reads of the records being decided (queries may lag).
    const res = await this.store.get<Resolution>(keys.resolution(id));
    if (!res) throw new DomainError('Resolution not found.');
    const current = await this.store.get<Drift>(keys.drift(res.driftId));
    if (!current) throw new DomainError('Drift not found.');
    await this.assertCanSee(current);

    const approvedIds = new Set(Array.isArray(input.approvedChangeIds) ? input.approvedChangeIds : []);
    const writes = input.decision === 'approved' && res.changes.some((c) => c.op && approvedIds.has(c.id));
    const syncNote = writes ? 'SYNTRA is applying them with the approver’s permissions.' : res.changes.some((c) => c.op) ? '' : SYNC_PENDING_NOTE;
    // Validates the input before anything is claimed.
    const out = decideResolution(res, current, input, { ...this.eventMeta(viewer), syncNote });
    if (writes && !this.opts.writer) throw new DomainError('SYNTRA cannot write to Jira or Confluence from here.');

    if (!(await this.store.claim(keys.decisionClaim(id), { by: viewer.accountId, at: this.clock().toISOString() }))) {
      throw new DomainError('This resolution has already been decided.');
    }
    let resolution: Resolution = writes ? { ...out.resolution, applyState: 'applying', results: [] } : out.resolution;
    await this.store.commit([
      { key: keys.resolution(id), value: resolution },
      { key: keys.drift(out.drift.id), value: out.drift },
    ]);
    await this.appendActivity([out.event]);
    const events = [out.event];
    if (writes) {
      const applied = await this.applyApproved(viewer, resolution, current);
      resolution = applied.resolution;
      if (applied.event) events.unshift(applied.event);
    }
    return this.snapshotWith(viewer, { resolutions: [resolution], drifts: [out.drift], events });
  }

  /** Retries approved changes that failed (or were cut off) without repeating those that worked. */
  async retryResolution(viewer: Viewer, resolutionId: unknown): Promise<Snapshot> {
    const id = assertId(resolutionId, 'resolution id');
    const res = await this.store.get<Resolution>(keys.resolution(id));
    if (!res) throw new DomainError('Resolution not found.');
    const drift = await this.store.get<Drift>(keys.drift(res.driftId));
    if (!drift) throw new DomainError('Drift not found.');
    await this.assertCanSee(drift);
    if (res.status !== 'approved' || !res.applyState || res.applyState === 'applied') throw new DomainError('There is nothing to retry for this resolution.');
    if (!this.opts.writer) throw new DomainError('SYNTRA cannot write to Jira or Confluence from here.');
    const applied = await this.applyApproved(viewer, res, drift);
    return this.snapshotWith(viewer, { resolutions: [applied.resolution], events: applied.event ? [applied.event] : [] });
  }

  private async applyApproved(viewer: Viewer, res: Resolution, drift: Drift): Promise<{ resolution: Resolution; event?: ActivityEvent }> {
    const lock = keys.applyLock(res.id);
    if (!(await this.store.claim(lock, { by: viewer.accountId, at: this.clock().toISOString() }, APPLY_LOCK_SECONDS))) {
      throw new DomainError('These changes are being applied right now. Refresh in a minute.');
    }
    try {
      const approved = res.changes.filter((c) => res.approvedChangeIds?.includes(c.id));
      const meta = await this.meta();
      const results = await applyChanges(this.opts.writer!, approved, res.results ?? [], meta.siteOrigin, () => this.clock().toISOString());
      const latest = (await this.store.get<Resolution>(keys.resolution(res.id))) ?? res;
      const resolution: Resolution = { ...latest, results, applyState: applyStateOf(results) };
      await this.store.commit([{ key: keys.resolution(res.id), value: resolution }]);

      const ok = results.filter((r) => r.state === 'applied');
      const failed = results.filter((r) => r.state === 'failed');
      const m = this.eventMeta(viewer);
      const event: ActivityEvent = {
        id: m.eventId,
        at: m.at,
        actor: m.actor,
        type: 'resolution.applied',
        message:
          `applied ${ok.length} of ${results.length} approved changes for ${drift.key}` +
          (ok.length ? `: ${ok.map((r) => r.message.replace(/\.$/, '')).join('; ')}` : '') +
          (failed.length ? `. Failed: ${failed.map((r) => r.message.replace(/\.$/, '')).join('; ')}` : '') +
          '.',
        driftId: drift.id,
        resolutionId: res.id,
      };
      await this.appendActivity([event]);
      // Jira triggers use ignoreSelf, so SYNTRA never hears about the issue it
      // just created. Read it now so the drift can resolve on its own.
      if (ok.length && this.opts.enqueueSync) {
        const meta = await this.meta();
        if (!this.syncInFlight(meta.sync)) await this.requestSync({ meta }).catch((e) => console.warn('[syntra] post-apply sync not queued', e));
      }
      return { resolution, event };
    } finally {
      await this.store.commit([{ key: lock, value: undefined }]);
    }
  }

  /**
   * The viewer's snapshot with records just written laid over it. KVS queries
   * are eventually consistent, so a fresh list could miss the latest writes.
   */
  private async snapshotWith(viewer: Viewer, fresh: { drifts?: Drift[]; resolutions?: Resolution[]; events?: ActivityEvent[] }): Promise<Snapshot> {
    const state = await this.loadState();
    const overlay = <T extends { id: string }>(list: T[], next: T[] = []) => {
      const byId = new Map(next.map((x) => [x.id, x]));
      return [...list.map((x) => byId.get(x.id) ?? x), ...next.filter((x) => !list.some((y) => y.id === x.id))];
    };
    state.drifts = overlay(state.drifts, fresh.drifts);
    state.resolutions = overlay(state.resolutions, fresh.resolutions);
    state.activity = overlay(state.activity, fresh.events).sort((a, b) => b.at.localeCompare(a.at));
    return this.toSnapshot(state, viewer);
  }

  /**
   * A viewer may act on a drift only if they can browse its Jira project and
   * view its requirement page's space. Answers "not found" so hidden drifts stay hidden.
   */
  private async assertCanSee(drift: Drift) {
    if (!this.opts.access) return;
    const visible = await this.opts.access.visibleProjects([drift.project]);
    if (!visible.has(drift.project)) throw new DomainError('Drift not found.');
    const req = drift.requirement.source;
    if (req.kind === 'confluence' && req.container && !(await this.opts.access.visibleSpaces([req.container])).has(req.container)) throw new DomainError('Drift not found.');
  }

  // ── AI explanations (Forge LLMs) ─────────────────────────────────────────

  /** Reserves one LLM call against the daily cap. False when the cap is reached. */
  private async reserveAiCall(): Promise<boolean> {
    const meta = await this.meta();
    const day = this.clock().toISOString().slice(0, 10);
    const calls = meta.ai?.day === day ? meta.ai.calls : 0;
    if (calls >= DAILY_AI_LIMIT) return false;
    await this.store.commit([{ key: keys.meta, value: { ...meta, ai: { day, calls: calls + 1 } } satisfies Meta }]);
    return true;
  }

  /** Writes the explanation onto the latest stored drift, unless the drift changed meanwhile. */
  private async saveExplanation(id: string, explanation: Drift['explanation']): Promise<Drift | undefined> {
    const latest = await this.store.get<Drift>(keys.drift(id));
    if (!latest || latest.fingerprint !== explanation?.fingerprint) return undefined;
    const next = { ...latest, explanation };
    await this.store.commit([{ key: keys.drift(id), value: next }]);
    return next;
  }

  /** "Explain" on a drift: asks Forge LLMs for an AI hypothesis about why it happened. */
  async explainDrift(viewer: Viewer, driftId: unknown): Promise<Snapshot> {
    const id = assertId(driftId, 'drift id');
    const settings = await this.settings();
    if (!settings.aiExplanations) throw new DomainError('AI explanations are turned off in Settings.');
    if (!this.opts.llm) throw new DomainError('AI explanations are not available on this installation.');
    const drift = await this.store.get<Drift>(keys.drift(id));
    if (!drift) throw new DomainError('Drift not found.');
    await this.assertCanSee(drift);

    if (needsExplanation(drift)) {
      if (!(await this.reserveAiCall())) throw new DomainError('SYNTRA has reached today’s limit for AI explanations. Try again tomorrow.');
      let explanation;
      try {
        explanation = await writeExplanation(this.opts.llm, drift, this.clock().toISOString());
      } catch (e) {
        if (e instanceof ExplanationRejected) {
          console.warn('[syntra] explanation rejected', e.message, e.detail ?? '');
          throw new DomainError('SYNTRA could not produce an explanation that stays within the evidence. The verified finding is unaffected.');
        }
        console.error('[syntra] Forge LLM call failed', e);
        throw new DomainError('The AI service is not available right now. Try again later.');
      }
      const saved = await this.saveExplanation(id, explanation);
      if (!saved) throw new DomainError('This drift changed while the explanation was written. Try again.');
      const m = this.eventMeta(viewer);
      const event: ActivityEvent = { id: m.eventId, at: m.at, type: 'drift.explained', actor: m.actor, message: `requested an AI explanation for ${drift.key}.`, driftId: id };
      await this.appendActivity([event]);
      return this.snapshotWith(viewer, { drifts: [saved], events: [event] });
    }
    return this.snapshot(viewer);
  }

  /**
   * After detection: explains up to AUTO_EXPLAIN_PER_RUN active drifts that
   * have no current explanation, most severe first. Failures are logged and
   * skipped; the verified drifts are unaffected.
   */
  async autoExplain(): Promise<number> {
    const settings = await this.settings();
    if (!settings.aiExplanations || !this.opts.llm) return 0;
    const order = { critical: 0, warning: 1, info: 2 } as const;
    const todo = (await this.store.list<Drift>(keys.prefix.drift))
      .filter((d) => ['open', 'acknowledged', 'resolving'].includes(d.status) && d.severity !== 'info' && needsExplanation(d))
      .sort((a, b) => order[a.severity] - order[b.severity])
      .slice(0, AUTO_EXPLAIN_PER_RUN);
    let written = 0;
    for (const d of todo) {
      if (!(await this.reserveAiCall())) break;
      try {
        const explanation = await writeExplanation(this.opts.llm, d, this.clock().toISOString());
        if (await this.saveExplanation(d.id, explanation)) written++;
      } catch (e) {
        console.warn('[syntra] auto-explain skipped', d.key, e instanceof Error ? e.message : e, e instanceof ExplanationRejected ? (e.detail ?? '') : '');
      }
    }
    if (written) await this.appendActivity([{ ...this.syntraEvent('drift.explained', `wrote AI explanations for ${written} ${written === 1 ? 'drift' : 'drifts'}. They are hypotheses; review before acting.`) }]);
    return written;
  }

  /**
   * "Run scan" in live mode: queues a full read of Jira and Confluence. The
   * comparator runs when that read finishes, so the result arrives later.
   */
  async runScan(viewer: Viewer): Promise<{ snapshot: Snapshot; result: ScanResult }> {
    const state = await this.loadState();
    const result: ScanResult = { ...scanDrifts(state.drifts, state.requirements.length), state: 'queued' };
    if (this.syncInFlight(state.meta.sync)) {
      return { snapshot: await this.toSnapshot(state, viewer), result: { ...result, state: 'in-progress' } };
    }
    if (state.settings.watchedProjects.length === 0) {
      throw new DomainError('Choose at least one Jira project in Settings before scanning.');
    }
    await this.requestSync(state);
    return { snapshot: await this.toSnapshot(state, viewer), result };
  }

  private syncInFlight(sync?: SyncStatus) {
    if (!sync || (sync.state !== 'queued' && sync.state !== 'running')) return false;
    const since = sync.startedAt ?? sync.requestedAt;
    return !!since && this.clock().getTime() - Date.parse(since) < SYNC_STALE_MS;
  }

  /** Marks the sync as queued (mutating `state.meta`) and pushes the job. */
  private async requestSync(state: Pick<State, 'meta'>) {
    if (!this.opts.enqueueSync) throw new Error('Sync queue is not configured.');
    const previous = state.meta.sync;
    state.meta = {
      ...state.meta,
      sync: { ...previous, state: 'queued', requestedAt: this.clock().toISOString(), startedAt: undefined, finishedAt: undefined },
    };
    await this.store.commit([{ key: keys.meta, value: state.meta }]);
    await this.opts.enqueueSync();
  }

  async updateSettings(viewer: Viewer, patch: unknown): Promise<Snapshot> {
    const clean = sanitiseSettingsPatch(patch);
    const state = await this.loadState();
    const next = { ...state.settings, ...clean };
    if (next.requirementLabel === next.decisionLabel) throw new DomainError('Requirement and decision labels must differ.');
    if (this.opts.access && clean.watchedProjects?.length) {
      // People can only add projects they can browse themselves.
      const visible = await this.opts.access.visibleProjects(clean.watchedProjects);
      const added = clean.watchedProjects.filter((k) => !state.settings.watchedProjects.includes(k));
      const hidden = added.filter((k) => !visible.has(k));
      if (hidden.length) throw new DomainError(`You can’t browse ${hidden.join(', ')} in Jira, so it can’t be added.`);
    }
    state.settings = next;
    const m = this.eventMeta(viewer);
    const event: ActivityEvent = { id: m.eventId, at: m.at, actor: m.actor, type: 'settings.updated', message: `Updated settings (${Object.keys(clean).join(', ')}).` };
    await this.persist(state, [{ key: keys.settings, value: next }], [event]);
    state.activity = [event, ...state.activity];
    // Changing what SYNTRA reads triggers a fresh read.
    const sourcesChanged = SYNC_FIELDS.some((k) => k in clean) && next.watchedProjects.length > 0;
    if (sourcesChanged && this.opts.enqueueSync && !this.syncInFlight(state.meta.sync)) await this.requestSync(state);
    return this.toSnapshot(state, viewer);
  }

  // ── ingestion and detection (queue consumer) ─────────────────────────────

  /** Appends events (any number) and prunes the oldest beyond ACTIVITY_LIMIT. */
  private async appendActivity(events: ActivityEvent[]) {
    if (events.length === 0) return;
    const existing = (await this.store.list<ActivityEvent>(keys.prefix.activity)).sort((a, b) => b.at.localeCompare(a.at));
    const writes: Write[] = events.map((e) => ({ key: keys.activity(e.at, e.id), value: e }));
    const overflow = existing.length + events.length - ACTIVITY_LIMIT;
    if (overflow > 0) for (const e of existing.slice(-overflow)) writes.push({ key: keys.activity(e.at, e.id), value: undefined });
    await writeAll(this.store, writes);
  }

  /**
   * Runs the drift engine over everything stored and saves requirements,
   * drifts and their activity. Deterministic; safe to run repeatedly.
   */
  async runDetection(): Promise<{ status: DetectionStatus; events: ActivityEvent[] }> {
    const p = keys.prefix;
    const [settings, meta, pages, pageContent, issues, issueContent, decisions, drifts, requirements, resolutions] = await Promise.all([
      this.settings(),
      this.meta(),
      this.store.list<ConfluencePage>(p.page),
      this.store.list<PageContent>(p.pageContent),
      this.store.list<JiraIssue>(p.issue),
      this.store.list<IssueContent>(p.issueContent),
      this.store.list<Decision>(p.decision),
      this.store.list<Drift>(p.drift),
      this.store.list<Requirement>(p.requirement),
      this.store.list<Resolution>(p.resolution),
    ]);
    // Issues SYNTRA created from approved resolutions count as linked work for their requirement.
    const extraLinks = new Map<string, string[]>();
    for (const r of resolutions) {
      const reqId = drifts.find((d) => d.id === r.driftId)?.requirementId;
      const created = (r.results ?? []).map((x) => x.createdKey).filter((k): k is string => !!k);
      if (reqId && created.length) extraLinks.set(reqId, [...(extraLinks.get(reqId) ?? []), ...created]);
    }
    const now = this.clock().toISOString();
    const out = detect({
      settings,
      now,
      pages,
      pageContent: new Map(pageContent.map((c) => [c.id, c])),
      issues,
      issueContent: new Map(issueContent.map((c) => [c.key, c])),
      decisions,
      existing: drifts,
      newId: this.newId,
      extraLinks,
    });

    // Rule-based fix proposals follow the drifts.
    const plan = planResolutions(out.drifts, resolutions, issues, now, this.newId);
    const updated = new Map(plan.drifts.map((d) => [d.id, d]));
    out.drifts = out.drifts.map((d) => updated.get(d.id) ?? d);
    out.events.push(...plan.events);

    const writes: Write[] = [];
    const nextReq = new Map(out.requirements.map((r) => [r.id, r]));
    for (const r of requirements) if (!nextReq.has(r.id)) writes.push({ key: keys.requirement(r.id), value: undefined });
    const before = new Map([...requirements.map((r) => [`r:${r.id}`, JSON.stringify(r)] as const), ...drifts.map((d) => [`d:${d.id}`, JSON.stringify(d)] as const)]);
    for (const r of out.requirements) if (before.get(`r:${r.id}`) !== JSON.stringify(r)) writes.push({ key: keys.requirement(r.id), value: r });
    for (const d of out.drifts) if (before.get(`d:${d.id}`) !== JSON.stringify(d)) writes.push({ key: keys.drift(d.id), value: d });
    for (const id of plan.deletes) writes.push({ key: keys.resolution(id), value: undefined });
    for (const r of plan.upserts) writes.push({ key: keys.resolution(r.id), value: r });

    const status: DetectionStatus = { ranAt: now, requirements: out.stats.requirements, compared: out.stats.compared, drifting: out.stats.drifting, untracked: out.stats.untracked };
    writes.push({ key: keys.meta, value: { ...meta, detection: status, detectionQueuedAt: undefined } satisfies Meta });
    await writeAll(this.store, writes);
    await this.appendActivity(out.events);
    return { status, events: out.events };
  }

  /** Event-driven: queue one detection run (debounced) after single records change. */
  async requestDetection(enqueueDetect: () => Promise<void>): Promise<boolean> {
    const meta = await this.meta();
    const queued = meta.detectionQueuedAt && this.clock().getTime() - Date.parse(meta.detectionQueuedAt) < SYNC_STALE_MS;
    if (queued || this.syncInFlight(meta.sync)) return false; // a full sync runs detection anyway
    await this.store.commit([{ key: keys.meta, value: { ...meta, detectionQueuedAt: this.clock().toISOString() } }]);
    await enqueueDetect();
    return true;
  }

  /** Runs a full sync, records the outcome, then runs detection. Never throws. */
  async runSync(engine: SyncEngine): Promise<SyncStatus> {
    const meta = await this.meta();
    const settings = await this.settings();
    const startedAt = this.clock().toISOString();
    await this.store.commit([{ key: keys.meta, value: { ...meta, sync: { ...meta.sync, state: 'running', startedAt } } }]);

    let status: SyncStatus;
    let siteOrigin = meta.siteOrigin;
    let message: string;
    try {
      const out = await engine.fullSync(settings);
      status = { ...out.status, requestedAt: meta.sync?.requestedAt };
      siteOrigin = out.siteOrigin ?? siteOrigin;
      const c = status.counts!;
      message =
        `Read ${c.issues} issues from ${c.projects} Jira ${c.projects === 1 ? 'project' : 'projects'}, ${c.pages} requirement ${c.pages === 1 ? 'page' : 'pages'} and ${c.decisions} decision ${c.decisions === 1 ? 'page' : 'pages'}.` +
        (status.truncated?.length ? ' Some content was over SYNTRA’s read limits.' : '') +
        (status.message ? ` ${status.message}` : '');
    } catch (e) {
      console.error('[syntra] sync failed', e);
      status = { state: 'failed', requestedAt: meta.sync?.requestedAt, startedAt, finishedAt: this.clock().toISOString(), message: 'Reading Jira or Confluence failed. SYNTRA will try again on the next scheduled run.' };
      message = status.message!;
    }
    const synced: Meta = { ...(await this.meta()), schemaVersion: SCHEMA_VERSION, sync: status, siteOrigin, lastScanAt: status.state === 'succeeded' ? status.finishedAt! : meta.lastScanAt };
    await this.store.commit([{ key: keys.meta, value: synced }]);

    if (status.state === 'succeeded') {
      try {
        const { status: d } = await this.runDetection();
        message +=
          d.requirements === 0
            ? ' No requirements were found in the labelled pages, so nothing was compared.'
            : ` Found ${d.requirements} requirements; compared ${d.compared} with linked Jira work; ${d.drifting} drifting${d.untracked ? `; ${d.untracked} have no linked Jira work` : ''}.`;
      } catch (e) {
        console.error('[syntra] detection failed', e);
        message += ' Drift detection failed and will run again on the next sync.';
      }
    }
    await this.appendActivity([this.syntraEvent(status.state === 'succeeded' ? 'sync.completed' : 'sync.failed', message)]);
    return status;
  }

  /** Scheduled run: queues a sync when auto-scan is on and nothing is in flight. */
  /** True (and marks the time) when the daily personal data report is due. */
  async privacyReportDue(): Promise<boolean> {
    const meta = await this.meta();
    if (meta.privacyReportedAt && this.clock().getTime() - Date.parse(meta.privacyReportedAt) < PRIVACY_INTERVAL_MS) return false;
    await this.store.commit([{ key: keys.meta, value: { ...meta, privacyReportedAt: this.clock().toISOString() } satisfies Meta }]);
    return true;
  }

  /** Reports stored account ids to Atlassian and erases closed accounts. */
  async runPrivacyReport(report: ReportFn) {
    const out = await reportAndPurge(this.store, report);
    if (out.closed) await this.appendActivity([this.syntraEvent('settings.updated', `removed ${out.closed} closed Atlassian ${out.closed === 1 ? 'account' : 'accounts'} from stored records.`)]);
    return out;
  }

  async scheduledSync(): Promise<boolean> {
    const [settings, meta] = await Promise.all([this.settings(), this.meta()]);
    if (!settings.autoScan || settings.watchedProjects.length === 0 || this.syncInFlight(meta.sync)) return false;
    await this.requestSync({ meta });
    return true;
  }
}

/**
 * The issues a viewer's snapshot needs: work linked to requirements or drifts,
 * plus one hop of dependencies either way (Impact and the Context Graph).
 * Keeps the invoke response small on large projects; the full set stays in
 * storage for detection.
 */
export function relevantIssues(state: { issues: JiraIssue[]; requirements: Requirement[]; drifts: Drift[] }): JiraIssue[] {
  const core = new Set<string>();
  for (const r of state.requirements) for (const k of r.linkedIssueKeys) core.add(k);
  for (const d of state.drifts) {
    for (const k of d.impactedIssueKeys) core.add(k);
    for (const e of d.evidence) if (e.source.kind === 'jira') core.add(e.source.key);
  }
  const keep = new Set(core);
  for (const i of state.issues) {
    if (core.has(i.key)) for (const dep of i.dependsOn) keep.add(dep);
    else if (i.dependsOn.some((k) => core.has(k))) keep.add(i.key);
  }
  return state.issues.filter((i) => keep.has(i.key));
}
