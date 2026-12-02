import { sanitiseSettingsPatch } from '../static/dashboard/src/domain/operations';
import type { JiraIssue } from '../static/dashboard/src/domain/types';
import { relevantIssues } from './service';
import { NeedsAuthenticationError } from '@forge/api';
import { describe, expect, it, vi } from 'vitest';
import { buildSampleSnapshot } from '../static/dashboard/src/data/mock/sampleData';
import type { Drift, Resolution, Snapshot } from '../static/dashboard/src/domain/types';
import type { ViewerAccess } from './access';
import { SyncEngine } from './ingest/sync';
import { buildHandlers, type ResolverDeps } from './resolvers';
import { ACTIVITY_LIMIT, keys, type Meta } from './storage/keys';
import { MemoryStore, type Store } from './storage/store';
import { SyntraService, SYNC_PENDING_NOTE } from './service';
import { fakeClient, rawIssue } from './test/fakes';

// Test fixture only: the fictional sample records are seeded into an
// in-memory store so the backend rules can be exercised end to end.
const fixture = buildSampleSnapshot();
const drift = fixture.drifts.find((d) => d.id === 'd-1042')!; // project PAY
const otherDrift = fixture.drifts.find((d) => d.project !== 'PAY')!;
const resolution = fixture.resolutions.find((r) => r.id === 'r-1042')!;

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };
const clock = () => new Date('2026-12-02T10:00:00.000Z');

/** Viewer access fake: which projects/spaces are visible, and known display names. */
function accessFor(projects: string[], names: Record<string, string> = {}): ViewerAccess {
  return {
    visibleProjects: async (k) => new Set(k.filter((x) => projects.includes(x))),
    visibleSpaces: async (k) => new Set(k),
    displayNames: async (ids) => new Map(ids.filter((i) => names[i]).map((i) => [i, names[i]])),
  };
}

function seeded(opts: { access?: ViewerAccess; enqueueSync?: () => Promise<void> } = {}) {
  const store = new MemoryStore();
  for (const d of [drift, otherDrift]) store.data.set(keys.drift(d.id), JSON.stringify(d));
  store.data.set(keys.resolution(resolution.id), JSON.stringify(resolution));
  let n = 0;
  return { store, svc: new SyntraService(store, { clock, newId: () => `evt-${++n}`, ...opts }) };
}
const ctx = (accountId?: string, accountType = 'licensed') => ({ accountId, accountType });

describe('SyntraService', () => {
  it('returns an honest, empty live snapshot when nothing has been read', async () => {
    const svc = new SyntraService(new MemoryStore(), { clock });
    const s = await svc.snapshot(ALICE);
    expect(s.dataMode).toBe('live');
    expect(s.drifts).toEqual([]);
    expect(s.lastScanAt).toBeNull();
    expect(s.sync).toEqual({ state: 'idle' });
    expect(s.trend.every((t) => t.critical + t.warning + t.info === 0)).toBe(true);
  });

  it('approves the selected changes, moves the drift to resolving and logs it', async () => {
    const access = accessFor(['PAY'], { 'acc-alice': 'Alice Ng', 'acc-bob': 'Bob Ray' });
    const { store, svc } = seeded({ access });
    const s = await svc.decideResolution(ALICE, 'r-1042', { decision: 'approved', approvedChangeIds: ['c1', 'c2', 'c3'] });

    const stored = (await store.get<Resolution>(keys.resolution('r-1042')))!;
    expect(stored).toMatchObject({ status: 'approved', approvedChangeIds: ['c1', 'c2', 'c3'], decidedByAccountId: 'acc-alice' });
    expect((await store.get<Drift>(keys.drift('d-1042')))!.status).toBe('resolving');
    expect(s.activity[0]).toMatchObject({ type: 'resolution.approved', actor: { name: 'You', accountId: 'acc-alice' } });
    expect(s.activity[0].message).toContain(SYNC_PENDING_NOTE);
    expect(s.currentUser).toMatchObject({ name: 'Alice Ng', initials: 'AN' });

    // Another reviewer sees Alice's real display name, resolved at read time.
    const bobView = await new SyntraService(store, { clock, access }).snapshot(BOB);
    expect(bobView.activity[0].actor.name).toBe('Alice Ng');
    expect(bobView.resolutions.find((r) => r.id === 'r-1042')!.decidedBy).toBe('Alice Ng');
    // Names are never written to storage.
    expect([...store.data.values()].join()).not.toContain('Alice Ng');
  });

  it('hides drifts, resolutions and activity from projects the viewer cannot browse', async () => {
    const { svc } = seeded({ access: accessFor(['PAY']) });
    const s = await svc.snapshot(ALICE);
    expect(s.drifts.map((d) => d.id)).toEqual(['d-1042']);
    const blind = await new SyntraService(seeded().store, { clock, access: accessFor([]) }).snapshot(ALICE);
    expect(blind.drifts).toEqual([]);
    expect(blind.resolutions).toEqual([]);
  });

  it('answers "not found" when acting on a drift in a hidden project', async () => {
    const { svc } = seeded({ access: accessFor(['PAY']) });
    await expect(svc.setDriftStatus(ALICE, otherDrift.id, 'acknowledged', undefined)).rejects.toThrow('Drift not found');
  });

  it('refuses to decide the same resolution twice', async () => {
    const { svc } = seeded();
    await svc.decideResolution(ALICE, 'r-1042', { decision: 'approved', approvedChangeIds: ['c1'] });
    await expect(svc.decideResolution(BOB, 'r-1042', { decision: 'rejected', approvedChangeIds: [], note: 'No' })).rejects.toThrow('already been decided');
  });

  it('rejects unknown change ids, empty approvals and reasonless rejections', async () => {
    const { svc } = seeded();
    await expect(svc.decideResolution(ALICE, 'r-1042', { decision: 'approved', approvedChangeIds: ['c99'] })).rejects.toThrow('Unknown change');
    await expect(svc.decideResolution(ALICE, 'r-1042', { decision: 'approved', approvedChangeIds: [] })).rejects.toThrow('at least one');
    await expect(svc.decideResolution(ALICE, 'r-1042', { decision: 'rejected', approvedChangeIds: [] })).rejects.toThrow('reason');
  });

  it('requires a reason to dismiss a drift', async () => {
    const { svc } = seeded();
    await expect(svc.setDriftStatus(ALICE, 'd-1042', 'dismissed', '  ')).rejects.toThrow('reason');
    const s = await svc.setDriftStatus(ALICE, 'd-1042', 'dismissed', 'Out of scope for v1');
    expect(s.drifts.find((d) => d.id === 'd-1042')).toMatchObject({ status: 'dismissed', statusNote: 'Out of scope for v1' });
  });

  it('validates settings patches', async () => {
    const { svc } = seeded();
    await expect(svc.updateSettings(ALICE, { minConfidence: 4 })).rejects.toThrow();
    await expect(svc.updateSettings(ALICE, { watchedProjects: ['pay; drop'] })).rejects.toThrow();
    await expect(svc.updateSettings(ALICE, { requirementLabel: 'Has Spaces' })).rejects.toThrow('lowercase');
    await expect(svc.updateSettings(ALICE, { decisionLabel: 'syntra-requirements' })).rejects.toThrow('differ');
    await expect(svc.updateSettings(ALICE, { isAdmin: true })).rejects.toThrow('No settings');
    const s = await svc.updateSettings(ALICE, { sensitivity: 'aggressive' });
    expect(s.settings.sensitivity).toBe('aggressive');
  });

  it('only lets people watch projects they can browse, and queues a read when sources change', async () => {
    const enqueueSync = vi.fn(async () => {});
    const { store, svc } = seeded({ access: accessFor(['PAY']), enqueueSync });
    await expect(svc.updateSettings(ALICE, { watchedProjects: ['PAY', 'HR'] })).rejects.toThrow('HR');
    const s = await svc.updateSettings(ALICE, { watchedProjects: ['PAY', 'PAY'] });
    expect(s.settings.watchedProjects).toEqual(['PAY']);
    expect(enqueueSync).toHaveBeenCalledTimes(1);
    expect((await store.get<Meta>(keys.meta))!.sync!.state).toBe('queued');
  });

  it('keeps only the newest activity events', async () => {
    const { store, svc } = seeded();
    for (let i = 0; i < ACTIVITY_LIMIT; i++) {
      const at = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
      store.data.set(keys.activity(at, `old-${i}`), JSON.stringify({ id: `old-${i}`, at, type: 'scan.completed', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'x' }));
    }
    await svc.setDriftStatus(ALICE, 'd-1042', 'acknowledged', undefined);
    const all = await store.list<{ id: string }>(keys.prefix.activity);
    expect(all).toHaveLength(ACTIVITY_LIMIT);
    expect(all.some((e) => e.id === 'old-0')).toBe(false);
  });
});

describe('sync lifecycle', () => {
  const site = fakeClient({
    jira: {
      '/rest/api/3/project/search': () => ({ values: [{ key: 'PAY', name: 'Payments' }], isLast: true }),
      '/rest/api/3/search/jql': () => ({ issues: [rawIssue('PAY-214')], isLast: true }),
    },
  }).client;

  it('needs at least one watched project before scanning', async () => {
    const { svc } = seeded({ enqueueSync: async () => {} });
    await expect(svc.runScan(ALICE)).rejects.toThrow('Choose at least one Jira project');
  });

  it('queues one sync and does not queue another while it is in flight', async () => {
    const enqueueSync = vi.fn(async () => {});
    const { store, svc } = seeded({ enqueueSync });
    store.data.set(keys.settings, JSON.stringify({ watchedProjects: ['PAY'] }));
    const first = await svc.runScan(ALICE);
    expect(first.result.state).toBe('queued');
    expect(first.snapshot.sync?.state).toBe('queued');
    const second = await svc.runScan(ALICE);
    expect(second.result.state).toBe('in-progress');
    expect(enqueueSync).toHaveBeenCalledTimes(1);
  });

  it('records a completed sync with counts and an honest activity message', async () => {
    const { store, svc } = seeded();
    store.data.set(keys.settings, JSON.stringify({ watchedProjects: ['PAY'] }));
    const status = await svc.runSync(new SyncEngine(store, site, clock));
    expect(status).toMatchObject({ state: 'succeeded', counts: { projects: 1, issues: 1 }, confluenceConnected: false });
    const meta = (await store.get<Meta>(keys.meta))!;
    expect(meta.lastScanAt).toBe('2026-12-02T10:00:00.000Z');
    expect(meta.siteOrigin).toBe('https://acme.atlassian.net');
    const [event] = (await store.list<{ type: string; message: string }>(keys.prefix.activity));
    expect(event.type).toBe('sync.completed');
    expect(event.message).toContain('Read 1 issues from 1 Jira project');
    expect(event.message).toContain('No requirements were found in the labelled pages');
  });

  it('records a failed sync without throwing or leaking details', async () => {
    const { store, svc } = seeded();
    const broken = { fullSync: async () => { throw new Error('socket hang up: internal host 10.0.0.1'); } } as unknown as SyncEngine;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = await svc.runSync(broken);
    spy.mockRestore();
    expect(status.state).toBe('failed');
    expect(status.message).not.toContain('10.0.0.1');
    expect((await store.list<{ type: string }>(keys.prefix.activity))[0].type).toBe('sync.failed');
  });

  it('scheduled runs respect auto-scan and the in-flight guard', async () => {
    const enqueueSync = vi.fn(async () => {});
    const { store, svc } = seeded({ enqueueSync });
    expect(await svc.scheduledSync()).toBe(false); // no projects yet
    store.data.set(keys.settings, JSON.stringify({ watchedProjects: ['PAY'], autoScan: false }));
    expect(await svc.scheduledSync()).toBe(false);
    store.data.set(keys.settings, JSON.stringify({ watchedProjects: ['PAY'], autoScan: true }));
    expect(await svc.scheduledSync()).toBe(true);
    expect(await svc.scheduledSync()).toBe(false); // already queued
    expect(enqueueSync).toHaveBeenCalledTimes(1);
  });
});

describe('resolver handlers', () => {
  const deps = (store: Store, access = accessFor(['PAY'])): ResolverDeps => ({
    store,
    userClient: () => fakeClient({}).client,
    access: () => access,
    enqueueSync: async () => {},
  });

  it('requires a signed-in, licensed user', async () => {
    const h = buildHandlers(deps(seeded().store));
    expect(await h.getSnapshot({ payload: {}, context: ctx(undefined) })).toEqual({ ok: false, error: expect.stringContaining('Sign in') });
    expect(await h.getSnapshot({ payload: {}, context: ctx('acc-x', 'anonymous') })).toEqual({ ok: false, error: expect.stringContaining('licensed') });
    const ok = (await h.getSnapshot({ payload: {}, context: ctx('acc-x') })) as { ok: true; data: Snapshot };
    expect(ok.ok).toBe(true);
    expect(ok.data.drifts.map((d) => d.id)).toEqual(['d-1042']);
  });

  it('rejects malformed ids before touching storage', async () => {
    const h = buildHandlers(deps(seeded().store));
    const res = await h.setDriftStatus({ payload: { driftId: 'drift:../x', status: 'acknowledged' }, context: ctx('acc-x') });
    expect(res).toEqual({ ok: false, error: 'Invalid drift id.' });
  });

  it('hides internal errors behind a generic message', async () => {
    const broken: Store = { get: async () => { throw new Error('KVS exploded: secret detail'); }, list: async () => { throw new Error('secret'); }, listEntries: async () => { throw new Error('secret'); }, commit: async () => {}, claim: async () => true };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await buildHandlers(deps(broken)).getSnapshot({ payload: {}, context: ctx('acc-x') });
    spy.mockRestore();
    expect(res).toEqual({ ok: false, error: 'SYNTRA could not complete the request. Try again in a moment.' });
  });

  it('lets the Forge consent flow through when the user has not granted access yet', async () => {
    const access = accessFor([]);
    access.visibleProjects = async () => { throw new NeedsAuthenticationError('consent needed', 'jira'); };
    await expect(buildHandlers(deps(seeded().store, access)).getSnapshot({ payload: {}, context: ctx('acc-x') })).rejects.toBeInstanceOf(NeedsAuthenticationError);
  });
});

describe('limits', () => {
  it('caps watched projects so one storage read covers every issue', () => {
    const keys16 = Array.from({ length: 16 }, (_, i) => `P${i}`);
    expect(() => sanitiseSettingsPatch({ watchedProjects: keys16 })).toThrow('at most 15');
    expect(sanitiseSettingsPatch({ watchedProjects: keys16.slice(0, 15) }).watchedProjects).toHaveLength(15);
  });

  it('sends only issues the UI needs: linked work and one hop of dependencies', () => {
    const issue = (key: string, dependsOn: string[] = []) => ({ key, dependsOn }) as unknown as JiraIssue;
    const out = relevantIssues({
      issues: [issue('PAY-1', ['PLAT-9']), issue('PAY-2', ['PAY-1']), issue('PLAT-9'), issue('PAY-3'), issue('PAY-4', ['PAY-3'])],
      requirements: [{ linkedIssueKeys: ['PAY-1'] } as never],
      drifts: [],
    });
    expect(out.map((i) => i.key).sort()).toEqual(['PAY-1', 'PAY-2', 'PLAT-9']);
  });
});
