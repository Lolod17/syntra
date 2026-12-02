/**
 * The reference scenario end to end, through the same entry points Forge
 * calls: sync → detect → propose → approve (as a user) → product event →
 * detect again → drift resolved. Jira and Confluence are an in-memory fake
 * that stores what SYNTRA writes, so the loop closes on real reads.
 */
import { describe, expect, it } from 'vitest';
import type { Drift, Resolution } from '../static/dashboard/src/domain/types';
import { buildHandlers } from './resolvers';
import type { WriteInit } from './ingest/client';
import { SyncEngine } from './ingest/sync';
import { reportAndPurge } from './privacy';
import { DEFAULT_SETTINGS, SyntraService } from './service';
import { keys } from './storage/keys';
import { MemoryStore } from './storage/store';
import { fakeClient, rawIssue, rawPage } from './test/fakes';
import { handleProductEvent } from './triggers';

const PRD = `<h2>Supported payment methods</h2><ul><li>Visa</li><li>Mastercard</li><li>PayPal</li></ul>
<p>Tracked in <ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">PAY-214</ac:parameter></ac:structured-macro></p>`;

/** A tiny Atlassian site: PAY project, one PRD page, and writes that stick. */
function site() {
  const issues = new Map([['PAY-214', rawIssue('PAY-214')]]);
  const comments: string[] = [];
  const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const flat = (adf: unknown) => JSON.stringify(adf).match(/"text":"([^"]*)"/g)?.map((m) => m.slice(8, -1)).join(' ') ?? '';
  const { client } = fakeClient({
    jira: {
      '/rest/api/3/project/search': () => ({ values: [{ key: 'PAY', name: 'Payments' }], isLast: true }),
      '/rest/api/3/search/jql': () => ({ issues: [...issues.values()], isLast: true }),
      '/rest/api/3/issue/[A-Z]+-\\d+': (u) => issues.get(u.pathname.split('/').pop()!) ?? 404,
      '/rest/api/3/issue/createmeta/PAY/issuetypes': () => ({ issueTypes: [{ id: '3', name: 'Task', hierarchyLevel: 0 }] }),
      '/rest/api/3/issue': (_u, init?: WriteInit) => {
        const fields = (init!.body as { fields: { summary: string; description: unknown } }).fields;
        const key = `PAY-${300 + issues.size}`;
        issues.set(key, rawIssue(key, { summary: fields.summary, status: { name: 'To Do', statusCategory: { key: 'new' } }, description: doc(flat(fields.description)) }));
        return { id: '1', key };
      },
      '/rest/api/3/issueLinkType': () => ({ issueLinkTypes: [{ name: 'Relates', outward: 'relates to' }] }),
      '/rest/api/3/issueLink': () => undefined,
      '/rest/api/3/issue/PAY-214/comment': (_u, init) => (comments.push(flat((init!.body as { body: unknown }).body)), { id: '9' }),
      '/rest/api/3/myself': () => ({ accountId: 'acc-pm' }),
    },
    confluence: {
      '/wiki/rest/api/search': (u) => ({ results: (u.searchParams.get('cql') ?? '').includes('syntra-requirements') ? [{ content: { id: '501' } }] : [], _links: {} }),
      '/wiki/api/v2/pages/501': () => rawPage('501', ['syntra-requirements'], PRD),
      '/wiki/api/v2/spaces': () => ({ results: [{ id: '100', key: 'PAY' }] }),
    },
  });
  return { client, issues, comments };
}

describe('PayPal drift, end to end', () => {
  it('detects, proposes, applies on approval, and resolves once Jira reflects it', async () => {
    const store = new MemoryStore();
    const atlassian = site();
    let n = 0;
    const clock = () => new Date('2026-12-02T10:00:00.000Z');
    const newId = () => `e${++n}`;
    await store.commit([{ key: keys.settings, value: { ...DEFAULT_SETTINGS, watchedProjects: ['PAY'] } }]);

    // 1. Queue consumer: full sync + detection + proposal.
    await new SyntraService(store, { clock, newId }).runSync(new SyncEngine(store, atlassian.client, clock));
    const drift = (await store.list<Drift>(keys.prefix.drift))[0];
    expect(drift).toMatchObject({ severity: 'critical', status: 'open', finding: expect.stringContaining('Not found: PayPal') });
    const res = (await store.list<Resolution>(keys.prefix.resolution))[0];
    expect(res).toMatchObject({ status: 'proposed', provenance: 'verified', driftId: drift.id });

    // 2. The UI approves through the resolver, as a licensed user. Writes run as that user.
    const handlers = buildHandlers({
      store,
      userClient: () => atlassian.client,
      access: () => ({ visibleProjects: async (k) => new Set(k), visibleSpaces: async (k) => new Set(k), displayNames: async () => new Map([['acc-pm', 'Priya']]) }),
      enqueueSync: async () => void syncs++,
    });
    let syncs = 0;
    const out = await handlers.decideResolution({
      payload: { resolutionId: res.id, decision: 'approved', approvedChangeIds: ['create', 'comment-issue'] },
      context: { accountId: 'acc-pm', accountType: 'licensed' },
    } as never);
    expect(out.ok).toBe(true);
    expect(atlassian.issues.has('PAY-301')).toBe(true);
    expect(atlassian.comments[0]).toContain('Tracked in PAY-301');
    const approved = await store.get<Resolution>(keys.resolution(res.id));
    expect(approved).toMatchObject({ applyState: 'applied', decidedBy: 'Atlassian user', decidedByAccountId: 'acc-pm' });

    // 3. Jira triggers ignore SYNTRA's own writes (ignoreSelf), so the approval
    // queues a full sync itself. That sync reads PAY-301 and closes the drift.
    expect(syncs).toBe(1);
    let queued = 0;
    await handleProductEvent({ eventType: 'avi:jira:updated:issue', issue: { key: 'PAY-214' } }, store, atlassian.client, async () => void queued++);
    expect(queued).toBe(0); // the queued sync runs detection anyway
    await new SyntraService(store, { clock, newId }).runSync(new SyncEngine(store, atlassian.client, clock));
    const closed = await store.get<Drift>(keys.drift(drift.id));
    expect(closed).toMatchObject({ status: 'resolved' });

    // The activity log tells the whole story, in order of what happened.
    const types = (await store.list<{ type: string }>(keys.prefix.activity)).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['sync.completed', 'drift.detected', 'resolution.proposed', 'resolution.approved', 'resolution.applied', 'drift.resolved']));

    // 4. Daily personal data report: the approver's account is closed, so the id is erased everywhere.
    const before = [...store.data.values()].join();
    expect(before).toContain('acc-pm');
    const report = await reportAndPurge(store, async (accounts) => accounts.map((a) => ({ accountId: a.accountId, status: a.accountId === 'acc-pm' ? 'closed' : 'updated' })));
    expect(report.closed).toBe(1);
    const after = [...store.data.entries()].filter(([k]) => !k.startsWith('content:')).map(([, v]) => v).join();
    expect(after).not.toContain('acc-pm');
  });
});
