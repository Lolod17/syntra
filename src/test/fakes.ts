import type { Route } from '@forge/api';
import { ProductHttpError, type ProductClient, type WriteInit } from '../ingest/client';

type Handler = (url: URL, init?: WriteInit) => unknown;

/**
 * Fake Jira/Confluence. Routes are matched on pathname. Handlers receive the
 * parsed URL, so tests also check that query strings are encoded correctly.
 * Return a number from a handler to answer with that HTTP status.
 */
export function fakeClient(routes: { jira?: Record<string, Handler>; confluence?: Record<string, Handler> }) {
  const calls: string[] = [];
  const call = (product: 'jira' | 'confluence') => async <T>(r: Route, init?: WriteInit): Promise<T> => {
    calls.push(`${product} ${init ? `${init.method} ` : ''}${r.value}`);
    const url = new URL(r.value, 'https://site.example');
    const table = routes[product] ?? {};
    const match = Object.entries(table).find(([pattern]) => new RegExp(`^${pattern}$`).test(url.pathname));
    if (!match) throw new ProductHttpError(product, 404, r.value);
    const out = match[1](url, init ? structuredClone(init) : undefined);
    if (typeof out === 'number') throw new ProductHttpError(product, out, r.value);
    return structuredClone(out) as T;
  };
  const client: ProductClient = { jira: call('jira'), confluence: call('confluence') };
  return { client, calls };
}

export const rawIssue = (key: string, extra: Record<string, unknown> = {}) => ({
  id: key.replace(/\D/g, ''),
  key,
  self: `https://acme.atlassian.net/rest/api/3/issue/${key.replace(/\D/g, '')}`,
  fields: {
    summary: `Summary of ${key}`,
    issuetype: { name: 'Story' },
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    priority: { name: 'High' },
    assignee: { accountId: 'acc-dev' },
    components: [{ name: 'Payments Core' }],
    issuelinks: [],
    updated: '2026-12-01T10:00:00.000+0000',
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Support Visa and Mastercard.' }] }] },
    labels: [],
    project: { key: key.split('-')[0], name: 'Payments' },
    ...extra,
  },
});

export const rawPage = (id: string, labels: string[], body: string, spaceId = '100') => ({
  id,
  title: `Page ${id}`,
  spaceId,
  version: { number: 3, createdAt: '2026-11-30T09:00:00.000Z', authorId: 'acc-pm' },
  body: { storage: { value: body } },
  labels: { results: labels.map((name) => ({ name })) },
  _links: { webui: `/spaces/PAY/pages/${id}` },
});
