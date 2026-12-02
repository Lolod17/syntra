import { describe, expect, it } from 'vitest';
import type { ConfluencePage, Drift, JiraIssue, Resolution } from '../../static/dashboard/src/domain/types';
import { detect } from '../detect/engine';
import { mapPage } from '../ingest/confluence';
import { mapIssue } from '../ingest/jira';
import type { WriteInit } from '../ingest/client';
import { DEFAULT_SETTINGS, SyntraService } from '../service';
import { keys } from '../storage/keys';
import { MemoryStore } from '../storage/store';
import { fakeClient, rawIssue, rawPage } from '../test/fakes';
import { paypalDrift, SCENARIO_NOW, seed } from '../test/scenario';
import { applyChanges, toAdf, toStorage } from './apply';
import { planResolutions, proposeResolution } from './propose';

const now = () => SCENARIO_NOW;
let seq = 0;
const newId = () => `id${++seq}`;

/** A Jira + Confluence site that accepts SYNTRA's writes and records them. */
function writableSite(opts: { failComment?: number; failPage?: number; noTask?: boolean } = {}) {
  const posts: { path: string; body: unknown }[] = [];
  const record = (path: string, init?: WriteInit) => {
    if (init) posts.push({ path, body: init.body });
  };
  let next = 301;
  const site = fakeClient({
    jira: {
      '/rest/api/3/issue/createmeta/PAY/issuetypes': () => ({
        issueTypes: [
          { id: '1', name: 'Epic', hierarchyLevel: 1 },
          { id: '2', name: 'Sub-task', subtask: true, hierarchyLevel: -1 },
          ...(opts.noTask ? [] : [{ id: '3', name: 'Task', hierarchyLevel: 0 }]),
          { id: '4', name: 'Story', hierarchyLevel: 0 },
        ],
      }),
      '/rest/api/3/issue': (u, init) => (record(u.pathname, init), { id: '9', key: `PAY-${next++}` }),
      '/rest/api/3/issue/PAY-214/comment': (u, init) => opts.failComment ?? (record(u.pathname, init), { id: '77' }),
      '/rest/api/3/issueLinkType': () => ({ issueLinkTypes: [{ name: 'Blocks', outward: 'blocks' }, { name: 'Relates', outward: 'relates to' }] }),
      '/rest/api/3/issueLink': (u, init) => (record(u.pathname, init), undefined),
    },
    confluence: {
      '/wiki/api/v2/footer-comments': (u, init) => opts.failPage ?? (record(u.pathname, init), { id: '55', _links: { webui: '/spaces/PAY/pages/501?focusedCommentId=55' } }),
    },
  });
  return { ...site, posts };
}

describe('proposals', () => {
  it('builds a rule-based proposal that only adds content', () => {
    const d = paypalDrift();
    const r = proposeResolution(d, SCENARIO_NOW, new Map());
    expect(r).toMatchObject({ status: 'proposed', provenance: 'verified', driftId: d.id, fingerprint: d.fingerprint });
    expect(r.confidence).toBeUndefined();
    expect(r.title).toContain('PayPal');
    expect(r.changes.map((c) => c.op?.type)).toEqual(['jira-create', 'jira-comment', 'confluence-comment']);
    expect(r.changes[0].op).toMatchObject({ projectKey: 'PAY', linkTo: 'PAY-214', summary: expect.stringContaining('Add PayPal') });
    expect(r.changes.every((c) => c.before === '')).toBe(true);
  });

  it('proposes once per drift version, withdraws stale proposals, and respects a rejection', () => {
    const d = paypalDrift();
    const first = planResolutions([d], [], [], SCENARIO_NOW, newId);
    expect(first.upserts).toHaveLength(1);
    expect(first.drifts[0].resolutionId).toBe(first.upserts[0].id);
    expect(first.events[0].type).toBe('resolution.proposed');
    const linked = first.drifts[0];

    expect(planResolutions([linked], first.upserts, [], SCENARIO_NOW, newId)).toMatchObject({ upserts: [], deletes: [], drifts: [] });

    const changed = { ...linked, fingerprint: 'paypal|apple pay#PAY-214' };
    const again = planResolutions([changed], first.upserts, [], SCENARIO_NOW, newId);
    expect(again.deletes).toEqual([first.upserts[0].id]);
    expect(again.upserts[0].fingerprint).toBe(changed.fingerprint);

    const rejected: Resolution = { ...first.upserts[0], status: 'rejected' };
    expect(planResolutions([linked], [rejected], [], SCENARIO_NOW, newId).upserts).toEqual([]);

    const dismissed = planResolutions([{ ...linked, status: 'dismissed' }], first.upserts, [], SCENARIO_NOW, newId);
    expect(dismissed.deletes).toEqual([first.upserts[0].id]);
    expect(dismissed.drifts[0].resolutionId).toBeUndefined();
  });

  it('refreshes the text of an undecided proposal when the link changes, keeping its id', () => {
    const old = { ...paypalDrift(), requirement: { ...paypalDrift().requirement, source: { ...paypalDrift().requirement.source, url: 'https://api.atlassian.com/wiki/x' } } };
    const first = planResolutions([old], [], [], SCENARIO_NOW, newId);
    const linked = { ...first.drifts[0], requirement: { ...old.requirement, source: { ...old.requirement.source, url: 'https://acme.atlassian.net/wiki/x' } } };
    const next = planResolutions([linked], first.upserts, [], SCENARIO_NOW, newId);
    expect(next.deletes).toEqual([]);
    expect(next.upserts).toHaveLength(1);
    expect(next.upserts[0].id).toBe(first.upserts[0].id);
    expect(next.upserts[0].changes[0].after).toContain('https://acme.atlassian.net/wiki/x');
    expect(next.upserts[0].changes[0].after).not.toContain('api.atlassian.com');
    // An approved proposal is never rewritten.
    expect(planResolutions([linked], [{ ...first.upserts[0], status: 'approved' }], [], SCENARIO_NOW, newId).upserts).toEqual([]);
  });
});

describe('writing approved changes', () => {
  it('formats text safely for Jira and Confluence', () => {
    expect(toAdf('Hi https://x.test/a\nnext\n\nNew para')).toEqual({
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hi ' }, { type: 'text', text: 'https://x.test/a', marks: [{ type: 'link', attrs: { href: 'https://x.test/a' } }] }, { type: 'hardBreak' }, { type: 'text', text: 'next' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'New para' }] },
      ],
    });
    expect(toStorage('<script>x</script> & "q"')).toBe('<p>&lt;script&gt;x&lt;/script&gt; &amp; &quot;q&quot;</p>');
  });

  it('creates the issue first, links it, and names it in the comment', async () => {
    const site = writableSite();
    const r = proposeResolution(paypalDrift(), SCENARIO_NOW, new Map());
    const results = await applyChanges(site.client, r.changes, [], 'https://acme.atlassian.net', now);

    expect(results.map((x) => [x.changeId, x.state])).toEqual([['create', 'applied'], ['comment-issue', 'applied'], ['comment-page', 'applied']]);
    expect(results[0]).toMatchObject({ createdKey: 'PAY-301', url: 'https://acme.atlassian.net/browse/PAY-301', message: 'Created PAY-301 (Task), linked to PAY-214.' });
    const [create, link, comment, page] = site.posts;
    expect(create).toMatchObject({ path: '/rest/api/3/issue', body: { fields: { project: { key: 'PAY' }, issuetype: { id: '3' }, summary: expect.stringContaining('PayPal') } } });
    expect(link.body).toEqual({ type: { name: 'Relates' }, inwardIssue: { key: 'PAY-214' }, outwardIssue: { key: 'PAY-301' } });
    expect(JSON.stringify(comment.body)).toContain('Tracked in PAY-301.');
    expect(page).toMatchObject({ path: '/wiki/api/v2/footer-comments', body: { pageId: '501', body: { representation: 'storage' } } });
    expect(results[2].url).toBe('https://acme.atlassian.net/wiki/spaces/PAY/pages/501?focusedCommentId=55');
  });

  it('falls back to another standard issue type, and records failures per change', async () => {
    const site = writableSite({ noTask: true, failComment: 403, failPage: 500 });
    const r = proposeResolution(paypalDrift(), SCENARIO_NOW, new Map());
    const results = await applyChanges(site.client, r.changes, [], undefined, now);
    expect(results[0]).toMatchObject({ state: 'applied', message: expect.stringContaining('(Story)') });
    expect(results[1]).toMatchObject({ state: 'failed', message: "You don't have permission to do this in Jira." });
    expect(results[2]).toMatchObject({ state: 'failed', message: 'Confluence returned an error (500). Try again.' });
  });
});

describe('approving in the service', () => {
  async function setup() {
    const store = new MemoryStore();
    const plan = planResolutions([paypalDrift()], [], [], SCENARIO_NOW, newId);
    await seed(store, plan.drifts);
    await store.commit([
      { key: keys.resolution(plan.upserts[0].id), value: plan.upserts[0] },
      { key: keys.meta, value: { schemaVersion: 1, lastScanAt: null, siteOrigin: 'https://acme.atlassian.net' } },
    ]);
    return { store, res: plan.upserts[0], drift: plan.drifts[0] };
  }
  const svc = (store: MemoryStore, writer = writableSite().client) => new SyntraService(store, { writer, clock: () => new Date(SCENARIO_NOW), newId });
  const viewer = { accountId: 'acc-pm' };

  it('applies only the selected changes as the approver and logs each step', async () => {
    const { store, res, drift } = await setup();
    const site = writableSite();
    const snap = await svc(store, site.client).decideResolution(viewer, res.id, { decision: 'approved', approvedChangeIds: ['create', 'comment-issue'] });

    expect(site.posts.map((p) => p.path)).toEqual(['/rest/api/3/issue', '/rest/api/3/issueLink', '/rest/api/3/issue/PAY-214/comment']);
    const stored = await store.get<Resolution>(keys.resolution(res.id));
    expect(stored).toMatchObject({ status: 'approved', applyState: 'applied', decidedByAccountId: 'acc-pm' });
    expect(stored?.results?.map((r) => r.changeId)).toEqual(['create', 'comment-issue']);
    expect((await store.get<Drift>(keys.drift(drift.id)))?.status).toBe('resolving');
    expect(snap.resolutions.find((r) => r.id === res.id)?.applyState).toBe('applied');
    expect(snap.activity.map((e) => e.type).sort()).toEqual(['resolution.applied', 'resolution.approved']);
    expect(snap.activity.find((e) => e.type === 'resolution.applied')?.message).toContain('Created PAY-301');
  });

  it('lets exactly one of two simultaneous decisions through', async () => {
    const { store, res } = await setup();
    const results = await Promise.allSettled([
      svc(store).decideResolution(viewer, res.id, { decision: 'approved', approvedChangeIds: ['comment-page'] }),
      svc(store).decideResolution({ accountId: 'acc-other' }, res.id, { decision: 'rejected', approvedChangeIds: [], note: 'Deferred to v2' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { message: 'This resolution has already been decided.' } });
  });

  it('does not use up the decision when the input is invalid or writing is unavailable', async () => {
    const { store, res } = await setup();
    await expect(svc(store).decideResolution(viewer, res.id, { decision: 'approved', approvedChangeIds: [] })).rejects.toThrow('Select at least one');
    await expect(new SyntraService(store).decideResolution(viewer, res.id, { decision: 'approved', approvedChangeIds: ['create'] })).rejects.toThrow('cannot write');
    await expect(svc(store).decideResolution(viewer, res.id, { decision: 'rejected', approvedChangeIds: [], note: 'Deferred to v2' })).resolves.toBeDefined();
    expect((await store.get<Resolution>(keys.resolution(res.id)))?.applyState).toBeUndefined();
  });

  it('retries only the changes that failed', async () => {
    const { store, res } = await setup();
    await svc(store, writableSite({ failComment: 503 }).client).decideResolution(viewer, res.id, { decision: 'approved', approvedChangeIds: ['create', 'comment-issue'] });
    expect((await store.get<Resolution>(keys.resolution(res.id)))?.applyState).toBe('partial');

    const site = writableSite();
    await svc(store, site.client).retryResolution(viewer, res.id);
    expect(site.posts.map((p) => p.path)).toEqual(['/rest/api/3/issue/PAY-214/comment']);
    expect(JSON.stringify(site.posts[0].body)).toContain('Tracked in PAY-301.');
    expect((await store.get<Resolution>(keys.resolution(res.id)))?.applyState).toBe('applied');
    await expect(svc(store).retryResolution(viewer, res.id)).rejects.toThrow('nothing to retry');
  });

  it('refuses to apply while another apply holds the lock', async () => {
    const { store, res } = await setup();
    await store.claim(keys.applyLock(res.id), { by: 'x' }, 120);
    await svc(store).decideResolution(viewer, res.id, { decision: 'approved', approvedChangeIds: ['create'] }).catch(() => undefined);
    // The decision is recorded, then the busy lock stops the write; retry later works.
    expect((await store.get<Resolution>(keys.resolution(res.id)))?.applyState).toBe('applying');
  });
});

describe('closing the loop', () => {
  it('counts the issue SYNTRA created as linked work, so the drift resolves when it is read back', () => {
    const prd = mapPage(
      rawPage('501', ['syntra-requirements'], '<h2>Supported payment methods</h2><ul><li>Visa</li><li>Mastercard</li><li>PayPal</li></ul><p>PAY-214</p>'),
      'PAY',
      'requirements',
    );
    const pay214 = mapIssue(rawIssue('PAY-214'));
    const pay301 = mapIssue(rawIssue('PAY-301', { summary: 'Add PayPal (required by Page 501)', description: undefined }));
    const base = {
      settings: { ...DEFAULT_SETTINGS, watchedProjects: ['PAY'] },
      now: SCENARIO_NOW,
      pages: [prd.page as ConfluencePage],
      pageContent: new Map([[prd.content.id, prd.content]]),
      issues: [pay214.issue, pay301.issue] as JiraIssue[],
      issueContent: new Map([[pay214.content.key, pay214.content], [pay301.content.key, pay301.content]]),
      decisions: [],
      newId,
    };
    const open = detect({ ...base, existing: [] });
    const d = open.drifts[0];
    expect(d.status).toBe('open');

    const closed = detect({ ...base, existing: [{ ...d, status: 'resolving' }], extraLinks: new Map([[d.requirementId!, ['PAY-301']]]) });
    expect(closed.drifts[0].status).toBe('resolved');
    expect(closed.events[0].message).toContain('PAY-301');
  });
});
