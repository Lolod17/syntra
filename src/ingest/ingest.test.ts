import { describe, expect, it } from 'vitest';
import { keys } from '../storage/keys';
import { MemoryStore } from '../storage/store';
import { DEFAULT_SETTINGS } from '../service';
import { fakeClient, rawIssue, rawPage } from '../test/fakes';
import { mapPage } from './confluence';
import { dependencies, mapIssue, normaliseStatus, readProjects, readSiteOrigin } from './jira';
import { SyncEngine } from './sync';
import { adfToText, extractIssueKeys, storageToText } from './text';

const settings = { ...DEFAULT_SETTINGS, watchedProjects: ['PAY'] };
const clock = () => new Date('2026-12-02T10:00:00.000Z');

describe('text extraction', () => {
  it('reads ADF descriptions as plain text', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'Scope' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Visa' }] }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Blocks ' }, { type: 'inlineCard', attrs: { url: 'https://acme.atlassian.net/browse/PAY-240' } }] },
      ],
    };
    const text = adfToText(doc);
    expect(text).toContain('Scope\nVisa');
    expect(extractIssueKeys(text)).toEqual(['PAY-240']);
  });

  it('keeps Jira macros as issue keys and decodes entities in storage format', () => {
    const xhtml =
      '<h2>Payment methods</h2><ul><li>Visa &amp; Mastercard</li><li>PayPal</li></ul>' +
      '<p><ac:structured-macro ac:name="jira" ac:schema-version="1"><ac:parameter ac:name="server">System JIRA</ac:parameter><ac:parameter ac:name="key">PAY-214</ac:parameter></ac:structured-macro></p>' +
      '<p><a href="https://acme.atlassian.net/browse/PAY-219">ticket</a></p><script>alert(1)</script>';
    const text = storageToText(xhtml);
    expect(text).toContain('Visa & Mastercard\nPayPal');
    expect(text).not.toContain('System JIRA');
    expect(text).not.toContain('alert');
    expect(extractIssueKeys(text)).toEqual(['PAY-214', 'PAY-219']);
  });

  it('ignores lowercase and zero-numbered lookalikes', () => {
    expect(extractIssueKeys('pay-1 PAY-0 UTF-8 ISO-8601 X-1 PAY-12')).toEqual(['UTF-8', 'ISO-8601', 'PAY-12']);
  });
});

describe('Jira mapping', () => {
  it('normalises status categories', () => {
    expect(normaliseStatus({ name: 'Code Review', statusCategory: { key: 'indeterminate' } })).toBe('In Review');
    expect(normaliseStatus({ name: 'Shipped', statusCategory: { key: 'done' } })).toBe('Done');
    expect(normaliseStatus({ name: 'Backlog', statusCategory: { key: 'new' } })).toBe('To Do');
  });

  it('reads blocking links as dependencies', () => {
    const links = [
      { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'PLAT-77' } },
      { type: { inward: 'is blocked by', outward: 'blocks' }, outwardIssue: { key: 'PAY-300' } },
      { type: { inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'ONB-1' } },
    ];
    expect(dependencies(links)).toEqual(['PLAT-77']);
  });

  it('maps an issue and stores only the account id of the assignee', () => {
    const { issue, content } = mapIssue(rawIssue('PAY-214'));
    expect(issue).toMatchObject({ key: 'PAY-214', status: 'In Progress', team: 'Payments Core', assignee: '', assigneeAccountId: 'acc-dev', url: 'https://acme.atlassian.net/browse/PAY-214' });
    expect(content.text).toContain('Support Visa and Mastercard.');
  });
});

function siteWith(issues: string[], opts: { pages?: ReturnType<typeof rawPage>[]; confluence?: false; truncated?: boolean } = {}) {
  const pages = opts.pages ?? [];
  return fakeClient({
    jira: {
      '/rest/api/3/project/search': (u) => ({ values: u.searchParams.getAll('keys').filter((k) => k === 'PAY').map((key) => ({ key, name: 'Payments' })), isLast: true }),
      '/rest/api/3/search/jql': (u) => {
        expect(u.searchParams.get('jql')).toBe('project = "PAY" ORDER BY updated DESC');
        return { issues: issues.map((k) => rawIssue(k)), isLast: !opts.truncated, nextPageToken: opts.truncated ? 'more' : undefined };
      },
      '/rest/api/3/issue/[A-Z]+-\\d+': (u) => {
        const key = u.pathname.split('/').pop()!;
        return issues.includes(key) ? rawIssue(key) : 404;
      },
    },
    confluence: opts.confluence === false
      ? {}
      : {
          '/wiki/rest/api/search': (u) => {
            const cql = u.searchParams.get('cql') ?? '';
            const label = /label = "([^"]+)"/.exec(cql)?.[1];
            return { results: pages.filter((p) => p.labels.results.some((l) => l.name === label)).map((p) => ({ content: { id: p.id } })), _links: {} };
          },
          '/wiki/api/v2/pages/\\d+': (u) => pages.find((p) => p.id === u.pathname.split('/').pop()) ?? 404,
          '/wiki/api/v2/spaces': () => ({ results: [{ id: '100', key: 'PAY' }] }),
        },
  });
}

describe('site links', () => {
  const gateway = { ...rawIssue('PAY-214'), self: 'https://api.atlassian.com/ex/jira/abc/rest/api/3/issue/10001' };

  it('never uses the api.atlassian.com gateway as the site', () => {
    expect(mapIssue(gateway).issue.url).toBeUndefined();
    expect(mapIssue(gateway, 'https://acme.atlassian.net').issue.url).toBe('https://acme.atlassian.net/browse/PAY-214');
  });

  it('reads the site address from serverInfo, custom domain first', async () => {
    const { client } = fakeClient({ jira: { '/rest/api/3/serverInfo': () => ({ baseUrl: 'https://acme.atlassian.net', displayUrl: 'https://jira.acme.com' }) } });
    expect(await readSiteOrigin(client)).toBe('https://jira.acme.com');
    expect(await readSiteOrigin(fakeClient({ jira: {} }).client)).toBeUndefined();
  });
});

describe('readProjects', () => {
  it('sends each key as its own keys parameter, once', async () => {
    const seen: string[][] = [];
    const { client } = fakeClient({ jira: { '/rest/api/3/project/search': (u) => { seen.push(u.searchParams.getAll('keys')); return { values: [{ key: 'PAY', name: 'Payments' }], isLast: true }; } } });
    expect(await readProjects(client, ['PAY', 'PAY', 'ONB'])).toEqual([{ key: 'PAY', name: 'Payments' }]);
    expect(seen).toEqual([['PAY', 'ONB']]);
  });
});

describe('SyncEngine', () => {
  const prd = rawPage('501', ['syntra-requirements'], '<p>Support Visa, Mastercard and PayPal. See PAY-214.</p>');
  const dec = rawPage('502', ['syntra-decision'], '<p>DEC: We will launch PayPal in the first release, as agreed with finance.</p>');

  it('mirrors watched projects and labelled pages into storage', async () => {
    const store = new MemoryStore();
    const { client } = siteWith(['PAY-214', 'PAY-219'], { pages: [prd, dec] });
    const { status, siteOrigin } = await new SyncEngine(store, client, clock).fullSync(settings);

    expect(status).toMatchObject({ state: 'succeeded', confluenceConnected: true, counts: { projects: 1, issues: 2, pages: 1, decisions: 1 } });
    expect(siteOrigin).toBe('https://acme.atlassian.net');
    expect(await store.get(keys.project('PAY'))).toEqual({ key: 'PAY', name: 'Payments', space: 'PAY' });
    expect(await store.get(keys.issue('PAY-219'))).toMatchObject({ key: 'PAY-219', assigneeAccountId: 'acc-dev' });
    expect(await store.get(keys.page('501'))).toMatchObject({ kind: 'requirements', space: 'PAY', linkedIssueKeys: ['PAY-214'], updatedByAccountId: 'acc-pm' });
    expect(await store.get(keys.decision('DEC-502'))).toMatchObject({ pageId: '502', summary: expect.stringContaining('launch PayPal') });
    expect(await store.get(keys.team('payments-core'))).toEqual({ id: 'payments-core', name: 'Payments Core', lead: '—' });
    // No display names are persisted anywhere.
    expect([...store.data.values()].join()).not.toMatch(/displayName/);
  });

  it('removes deleted issues and unlabelled pages after a complete read', async () => {
    const store = new MemoryStore();
    await new SyncEngine(store, siteWith(['PAY-214', 'PAY-219'], { pages: [prd, dec] }).client, clock).fullSync(settings);
    await new SyncEngine(store, siteWith(['PAY-214'], { pages: [prd] }).client, clock).fullSync(settings);
    expect(await store.get(keys.issue('PAY-219'))).toBeUndefined();
    expect(await store.get(keys.issueContent('PAY-219'))).toBeUndefined();
    expect(await store.get(keys.decision('DEC-502'))).toBeUndefined();
  });

  it('keeps existing issues when a project could not be read completely', async () => {
    const store = new MemoryStore();
    await new SyncEngine(store, siteWith(['PAY-214', 'PAY-219']).client, clock).fullSync(settings);
    const { status } = await new SyncEngine(store, siteWith(['PAY-214'], { truncated: true }).client, clock).fullSync(settings);
    expect(status.truncated?.[0]).toContain('PAY');
    expect(await store.get(keys.issue('PAY-219'))).toBeDefined();
  });

  it('drops issues of projects that are no longer watched', async () => {
    const store = new MemoryStore();
    await new SyncEngine(store, siteWith(['PAY-214']).client, clock).fullSync(settings);
    await new SyncEngine(store, siteWith([]).client, clock).fullSync({ ...settings, watchedProjects: [] });
    expect(await store.list(keys.prefix.issue)).toEqual([]);
    expect(await store.list(keys.prefix.project)).toEqual([]);
  });

  it('reports a missing Confluence connection instead of failing, and keeps stored pages', async () => {
    const store = new MemoryStore();
    await new SyncEngine(store, siteWith(['PAY-214'], { pages: [prd] }).client, clock).fullSync(settings);
    const { status } = await new SyncEngine(store, siteWith(['PAY-214'], { confluence: false }).client, clock).fullSync(settings);
    expect(status.confluenceConnected).toBe(false);
    expect(status.message).toContain('Confluence is not connected');
    expect(await store.get(keys.page('501'))).toBeDefined();
  });

  it('notes watched projects SYNTRA cannot see', async () => {
    const { status } = await new SyncEngine(new MemoryStore(), siteWith([]).client, clock).fullSync({ ...settings, watchedProjects: ['PAY', 'SECRET'] });
    expect(status.message).toContain('SECRET');
  });

  it('applies single-record events: label removed, issue deleted, unwatched project ignored', async () => {
    const store = new MemoryStore();
    await new SyncEngine(store, siteWith(['PAY-214'], { pages: [prd] }).client, clock).fullSync(settings);
    const unlabelled = rawPage('501', [], '<p>moved</p>');
    const engine = new SyncEngine(store, siteWith([], { pages: [unlabelled] }).client, clock);
    expect(await engine.upsertPage(settings, '501')).toBe('removed');
    expect(await engine.upsertIssue(settings, 'PAY-214')).toBe('removed');
    expect(await engine.upsertIssue(settings, 'HR-1')).toBe('ignored');
    expect(await store.get(keys.page('501'))).toBeUndefined();
  });

  it('caps very large page bodies', () => {
    const big = rawPage('9', ['syntra-requirements'], `<p>${'x'.repeat(70_000)}</p>`);
    const { content } = mapPage(big, 'PAY', 'requirements');
    expect(content.truncated).toBe(true);
    expect(content.text.length).toBe(50_000);
  });
});
