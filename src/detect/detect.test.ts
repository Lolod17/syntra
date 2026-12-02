import { describe, expect, it } from 'vitest';
import type { ConfluencePage, Decision, Drift, JiraIssue, Settings } from '../../static/dashboard/src/domain/types';
import { mapPage, type PageContent } from '../ingest/confluence';
import { mapIssue, type IssueContent } from '../ingest/jira';
import { SyncEngine } from '../ingest/sync';
import { storageToBlocks } from '../ingest/text';
import { DEFAULT_SETTINGS, SyntraService } from '../service';
import { keys } from '../storage/keys';
import { MemoryStore } from '../storage/store';
import { fakeClient, rawIssue, rawPage } from '../test/fakes';
import { detect, driftIdFor, type DetectionInput } from './engine';
import { extractRequirements, itemsFrom } from './extract';
import { itemCoverage, tokenIndex } from './match';

const NOW = '2026-12-02T10:00:00.000Z';
const settings: Settings = { ...DEFAULT_SETTINGS, watchedProjects: ['PAY'] };
const jiraMacro = (key: string) => `<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">${key}</ac:parameter></ac:structured-macro>`;

/** The reference scenario: the PRD lists PayPal, PAY-214 covers only cards. */
const PRD = `<h1>Checkout v2</h1><p>Owner: payments.</p>
<h2>Supported payment methods</h2><ul><li>Visa</li><li>Mastercard</li><li>PayPal</li></ul><p>Tracked in ${jiraMacro('PAY-214')}</p>
<h2>Background</h2><p>Long prose that is not a requirement and has no list.</p>`;

function issue(key: string, description: string, status = { name: 'In Progress', statusCategory: { key: 'indeterminate' } }, summary = `Card payments for ${key}`) {
  return mapIssue(rawIssue(key, { summary, status, description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: description }] }] } }));
}

function page(id: string, body: string, labels = ['syntra-requirements']) {
  return mapPage(rawPage(id, labels, body), 'PAY', labels.includes('syntra-decision') ? 'decision' : 'requirements', 'https://acme.atlassian.net');
}

function input(over: {
  pages?: ReturnType<typeof page>[];
  issues?: ReturnType<typeof issue>[];
  decisions?: Decision[];
  existing?: Drift[];
  settings?: Settings;
}): DetectionInput {
  const pages = over.pages ?? [page('501', PRD)];
  const issues = over.issues ?? [issue('PAY-214', 'Support Visa and Mastercard card payments.')];
  let n = 0;
  return {
    settings: over.settings ?? settings,
    now: NOW,
    pages: pages.map((p) => p.page as ConfluencePage),
    pageContent: new Map<string, PageContent>(pages.map((p) => [p.content.id, p.content])),
    issues: issues.map((i) => i.issue as JiraIssue),
    issueContent: new Map<string, IssueContent>(issues.map((i) => [i.content.key, i.content])),
    decisions: over.decisions ?? [],
    existing: over.existing ?? [],
    newId: () => `e${++n}`,
  };
}

describe('requirement extraction', () => {
  it('splits comma lists and strips labels, keys and links', () => {
    expect(itemsFrom('Supported methods: Visa, Mastercard and PayPal.', 6)).toEqual(['Visa', 'Mastercard', 'PayPal']);
    expect(itemsFrom('Apple Pay PAY-12 https://x.test/a', 6)).toEqual(['Apple Pay']);
    expect(itemsFrom('A long sentence that explains rationale rather than naming scope at all', 6)).toEqual([]);
  });

  it('reads sections with list items as requirements and skips prose-only sections', () => {
    const { page: p, content } = page('501', PRD);
    const reqs = extractRequirements(p as ConfluencePage, content.blocks, new Set(['PAY-214']), 'balanced');
    expect(reqs).toHaveLength(1);
    expect(reqs[0]).toMatchObject({ title: 'Supported payment methods', items: ['Visa', 'Mastercard', 'PayPal'], linkedIssueKeys: ['PAY-214'], linkedVia: 'section' });
  });

  it('keeps explicit ids and reads first-column table cells', () => {
    const body = '<h2>REQ-7: Wallets</h2><table><tr><th>Method</th><th>Notes</th></tr><tr><td>Apple Pay</td><td>iOS only, long explanation here</td></tr><tr><td>Google Pay</td><td>x</td></tr></table>';
    const reqs = extractRequirements({ id: '9', title: 'P' }, storageToBlocks(body), new Set(), 'balanced');
    expect(reqs[0]).toMatchObject({ id: 'REQ-7.9', title: 'Wallets', items: ['Apple Pay', 'Google Pay'], linkedVia: 'none' });
  });

  it('gives a stable id that does not depend on section order', () => {
    const a = extractRequirements({ id: '1', title: 'P' }, storageToBlocks('<h2>A</h2><ul><li>x</li></ul><h2>B</h2><ul><li>y</li></ul>'), new Set(), 'balanced');
    const b = extractRequirements({ id: '1', title: 'P' }, storageToBlocks('<h2>B</h2><ul><li>y</li></ul><h2>A</h2><ul><li>x</li></ul>'), new Set(), 'balanced');
    expect(a.find((r) => r.title === 'A')!.id).toBe(b.find((r) => r.title === 'A')!.id);
  });

  it('allows longer items at higher sensitivity', () => {
    const item = 'Refunds within seven days of purchase';
    expect(itemsFrom(item, 4)).toEqual([]);
    expect(itemsFrom(item, 10)).toEqual([item]);
  });
});

describe('item matching', () => {
  it('folds aliases and plurals', () => {
    const idx = tokenIndex('Supports Master Card and two cards; users log in with MFA');
    expect(itemCoverage('Mastercard', idx, 'balanced').covered).toBe(true);
    expect(itemCoverage('Card', idx, 'balanced').covered).toBe(true);
    expect(itemCoverage('Login', idx, 'balanced').covered).toBe(true);
    expect(itemCoverage('PayPal', idx, 'balanced').covered).toBe(false);
  });

  it('needs more of a multi-word item at aggressive sensitivity', () => {
    const idx = tokenIndex('Refund flow');
    expect(itemCoverage('Partial refund flow', idx, 'balanced').covered).toBe(false); // 2/3 < 0.75
    expect(itemCoverage('Partial refund flow', idx, 'conservative').covered).toBe(true); // 2/3 ≥ 0.5
  });
});

describe('drift engine', () => {
  it('detects the PayPal gap as a critical, verified drift', () => {
    const out = detect(input({}));
    expect(out.stats).toMatchObject({ requirements: 1, compared: 1, drifting: 1, untracked: 0, opened: 1 });
    const d = out.drifts[0];
    expect(d).toMatchObject({ severity: 'critical', status: 'open', project: 'PAY', impactedIssueKeys: ['PAY-214'] });
    expect(d.requirement.items).toEqual(['Visa', 'Mastercard', 'PayPal']);
    expect(d.implementation.items).toEqual(['Visa', 'Mastercard']);
    expect(d.title).toContain('PayPal');
    expect(d.finding).toContain('Not found: PayPal');
    expect(d.severityReasons?.[0]).toContain('PAY-214 (In Progress)');
    expect(d.explanation).toBeUndefined(); // no AI text is made up
    expect(d.evidence.every((e) => e.provenance === 'verified')).toBe(true);
    expect(d.evidence.find((e) => e.source.key === 'PAY-214')?.note).toBe('Mentions Visa and Mastercard; does not mention PayPal.');
    expect(out.events.map((e) => e.type)).toEqual(['drift.detected']);
    expect(out.requirements[0].status).toBe('drifting');
  });

  it('rates drift on unstarted work as warning, and page-level links with no overlap as info', () => {
    const todo = { name: 'Backlog', statusCategory: { key: 'new' } };
    expect(detect(input({ issues: [issue('PAY-214', 'Visa and Mastercard', todo)] })).drifts[0].severity).toBe('warning');

    const body = `<p>See ${jiraMacro('PAY-214')}</p><h2>Wallets</h2><ul><li>Apple Pay</li><li>Google Pay</li></ul>`;
    const d = detect(input({ pages: [page('501', body)], issues: [issue('PAY-214', 'Card payments only', todo)] })).drifts[0];
    expect(d.severity).toBe('info');
    expect(d.finding).toContain('linked on the page');
  });

  it('escalates when a decision log names a missing item', () => {
    const todo = { name: 'Backlog', statusCategory: { key: 'new' } };
    const dec = page('502', '<p>We will launch PayPal in the first release.</p>', ['syntra-decision']);
    const decision: Decision = { id: 'DEC-502', title: 'Launch wallets', pageId: '502', date: NOW, owner: '', summary: 'We will launch PayPal in the first release.' };
    const d = detect(input({ pages: [page('501', PRD), dec], issues: [issue('PAY-214', 'Visa and Mastercard', todo)], decisions: [decision] })).drifts[0];
    expect(d.severity).toBe('critical');
    expect(d.decisionIds).toEqual(['DEC-502']);
    expect(d.severityReasons?.join()).toContain('Launch wallets');
  });

  it('marks requirements with no linked work as untracked, without a drift', () => {
    const out = detect(input({ pages: [page('501', '<h2>Wallets</h2><ul><li>Apple Pay</li></ul>')] }));
    expect(out.drifts).toEqual([]);
    expect(out.requirements[0].status).toBe('untracked');
    expect(out.stats.untracked).toBe(1);
  });

  it('links issues that cite an explicit requirement id', () => {
    const out = detect(input({ pages: [page('501', '<h2>REQ-12 Wallets</h2><ul><li>Apple Pay</li><li>Google Pay</li></ul>')], issues: [issue('PAY-300', 'Implements REQ-12: Apple Pay only.')] }));
    expect(out.requirements[0]).toMatchObject({ linkedVia: 'issue', linkedIssueKeys: ['PAY-300'], status: 'drifting' });
    expect(out.drifts[0].finding).toContain('the issues cite this requirement');
  });

  it('reports nothing when every item is covered', () => {
    const out = detect(input({ issues: [issue('PAY-214', 'Visa, Mastercard and PayPal.')] }));
    expect(out.drifts).toEqual([]);
    expect(out.requirements[0].status).toBe('aligned');
  });
});

describe('drift lifecycle', () => {
  const first = () => detect(input({})).drifts[0];

  it('keeps one drift per requirement across runs, without new events', () => {
    const d = first();
    const again = detect(input({ existing: [{ ...d, status: 'acknowledged' }] }));
    expect(again.drifts).toHaveLength(1);
    expect(again.drifts[0]).toMatchObject({ id: d.id, key: d.key, status: 'acknowledged', detectedAt: d.detectedAt });
    expect(again.events).toEqual([]);
    expect(d.id).toBe(driftIdFor(again.requirements[0].id));
  });

  it('keeps a dismissed drift dismissed until what is missing changes', () => {
    const d = { ...first(), status: 'dismissed' as const, statusNote: 'Out of scope for v2' };
    expect(detect(input({ existing: [d] })).drifts[0].status).toBe('dismissed');

    const body = PRD.replace('<li>PayPal</li>', '<li>PayPal</li><li>Apple Pay</li>');
    const out = detect(input({ pages: [page('501', body)], existing: [d] }));
    expect(out.drifts[0].status).toBe('open');
    expect(out.events.map((e) => e.type)).toEqual(['drift.reopened']);
  });

  it('keeps an AI explanation only while the finding is unchanged', () => {
    const explanation = { text: 'x', confidence: 0.7, generatedAt: NOW, provenance: 'ai_hypothesis' as const };
    const d = { ...first(), explanation };
    expect(detect(input({ existing: [d] })).drifts[0].explanation).toEqual(explanation);
    expect(detect(input({ existing: [{ ...d, fingerprint: 'old' }] })).drifts[0].explanation).toBeUndefined();
  });

  it('resolves itself when the work catches up, and when the page goes away', () => {
    const d = first();
    const fixed = detect(input({ existing: [d], issues: [issue('PAY-214', 'Visa, Mastercard and PayPal.')] }));
    expect(fixed.drifts[0].status).toBe('resolved');
    expect(fixed.events[0].type).toBe('drift.resolved');

    const gone = detect(input({ existing: [d], pages: [] }));
    expect(gone.drifts[0].status).toBe('resolved');
    expect(gone.drifts[0].statusNote).toContain('no longer in the sources');
  });
});

describe('detection in the sync job', () => {
  function site(description: string) {
    const prd = rawPage('501', ['syntra-requirements'], PRD);
    return fakeClient({
      jira: {
        '/rest/api/3/project/search': () => ({ values: [{ key: 'PAY', name: 'Payments' }], isLast: true }),
        '/rest/api/3/search/jql': () => ({
          issues: [rawIssue('PAY-214', { description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: description }] }] } })],
          isLast: true,
        }),
      },
      confluence: {
        '/wiki/rest/api/search': (u) => ({ results: (u.searchParams.get('cql') ?? '').includes('syntra-requirements') ? [{ content: { id: '501' } }] : [], _links: {} }),
        '/wiki/api/v2/pages/501': () => prd,
        '/wiki/api/v2/spaces': () => ({ results: [{ id: '100', key: 'PAY' }] }),
      },
    }).client;
  }

  async function run(store: MemoryStore, description: string) {
    let n = 0;
    const svc = new SyntraService(store, { clock: () => new Date(NOW), newId: () => `id${++n}` });
    await store.commit([{ key: keys.settings, value: settings }]);
    await svc.runSync(new SyncEngine(store, site(description), () => new Date(NOW)));
    return svc;
  }

  it('runs after a sync, stores requirements and drifts, and reports counts', async () => {
    const store = new MemoryStore();
    const svc = await run(store, 'Support Visa and Mastercard.');
    const snap = await svc.snapshot({ accountId: 'acc-pm' });
    expect(snap.detection).toMatchObject({ requirements: 1, compared: 1, drifting: 1, untracked: 0 });
    expect(snap.requirements).toHaveLength(1);
    expect(snap.pages[0].requirementIds).toEqual([snap.requirements[0].id]);
    expect(snap.drifts[0]).toMatchObject({ severity: 'critical', title: expect.stringContaining('PayPal') });
    const completed = snap.activity.find((e) => e.type === 'sync.completed')!;
    expect(completed.message).toContain('Found 1 requirements; compared 1 with linked Jira work; 1 drifting.');
    expect(snap.activity.some((e) => e.type === 'drift.detected')).toBe(true);

    // When the ticket is updated, the next sync resolves the drift.
    const after = await (await run(store, 'Support Visa, Mastercard and PayPal.')).snapshot({ accountId: 'acc-pm' });
    expect(after.drifts[0].status).toBe('resolved');
    expect(after.requirements[0].status).toBe('aligned');
  });

  it('debounces event-driven detection runs', async () => {
    const store = new MemoryStore();
    let queued = 0;
    const svc = new SyntraService(store, { clock: () => new Date(NOW) });
    expect(await svc.requestDetection(async () => void queued++)).toBe(true);
    expect(await svc.requestDetection(async () => void queued++)).toBe(false);
    expect(queued).toBe(1);
    await svc.runDetection();
    expect((await svc.meta()).detectionQueuedAt).toBeUndefined();
    expect(await svc.requestDetection(async () => void queued++)).toBe(true);
  });
});

describe('viewer access on detected drifts', () => {
  it('hides drifts whose requirement page is in a space the viewer cannot see', async () => {
    const { applyViewerAccess } = await import('../access');
    const d = detect(input({})).drifts[0];
    const snap = { dataMode: 'live', currentUser: { id: 'v', name: '', initials: '', role: '' }, projects: [], teams: [], issues: [], pages: [], decisions: [], requirements: [], drifts: [d], resolutions: [], activity: [], settings, lastScanAt: null } as never;
    const access = (spaces: string[]) => ({
      visibleProjects: async (k: string[]) => new Set(k),
      visibleSpaces: async (k: string[]) => new Set(k.filter((x) => spaces.includes(x))),
      displayNames: async () => new Map([['acc-pm', 'Priya PM']]),
    });
    const seen = await applyViewerAccess(snap, 'v', access(['PAY']));
    expect(seen.drifts).toHaveLength(1);
    expect(seen.drifts[0].requirement.source.updatedBy).toBe('Priya PM');
    expect((await applyViewerAccess(snap, 'v', access([]))).drifts).toEqual([]);
  });
});
