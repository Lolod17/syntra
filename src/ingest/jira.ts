import { route } from '@forge/api';
import type { IssueStatus, JiraIssue, Project } from '../../static/dashboard/src/domain/types';
import type { ProductClient } from './client';
import { adfToText, extractIssueKeys } from './text';

/** Fields requested from Jira. Nothing else is read. */
export const ISSUE_FIELDS = [
  'summary', 'issuetype', 'status', 'priority', 'assignee', 'components',
  'issuelinks', 'duedate', 'updated', 'description', 'labels', 'project',
] as const;

export const MAX_ISSUES_PER_PROJECT = 300;
const PAGE = 100;

export interface RawIssue {
  id: string;
  key: string;
  self?: string;
  fields: {
    summary?: string;
    issuetype?: { name?: string };
    status?: { name?: string; statusCategory?: { key?: string } };
    priority?: { name?: string } | null;
    assignee?: { accountId?: string } | null;
    components?: { name?: string }[];
    issuelinks?: {
      type?: { name?: string; inward?: string; outward?: string };
      inwardIssue?: { key?: string };
      outwardIssue?: { key?: string };
    }[];
    duedate?: string | null;
    updated?: string;
    description?: unknown;
    labels?: string[];
    project?: { key?: string; name?: string };
  };
}

/** Text SYNTRA keeps per issue for the detection engine (stored apart from the issue record). */
export interface IssueContent {
  key: string;
  text: string;
  labels: string[];
  referencedKeys: string[];
}

export function normaliseStatus(raw: RawIssue['fields']['status']): IssueStatus {
  const name = raw?.name ?? '';
  const cat = raw?.statusCategory?.key;
  if (cat === 'done') return 'Done';
  if (/review|qa|verif|test/i.test(name)) return 'In Review';
  if (cat === 'indeterminate') return 'In Progress';
  return 'To Do';
}

/**
 * Dependencies: this issue depends on X when X blocks it, or when this issue
 * "depends on" X. Link type names vary by site, so match on the inward and
 * outward descriptions that Jira returns.
 */
export function dependencies(links: RawIssue['fields']['issuelinks']): string[] {
  const out = new Set<string>();
  for (const l of links ?? []) {
    const inward = (l.type?.inward ?? '').toLowerCase();
    const outward = (l.type?.outward ?? '').toLowerCase();
    // Inward link "is blocked by" X → X blocks this → depends on X.
    if (l.inwardIssue?.key && /blocked by|depends on/.test(inward)) out.add(l.inwardIssue.key);
    // Outward link "depends on" X → depends on X.
    if (l.outwardIssue?.key && /depends on|blocked by/.test(outward)) out.add(l.outwardIssue.key);
  }
  return [...out];
}

/**
 * Inside Forge, `self` points at the api.atlassian.com gateway, not the
 * site people open, so it is only trusted when it is a real site origin.
 */
function siteBase(self?: string): string | undefined {
  try {
    const origin = self ? new URL(self).origin : undefined;
    return origin && new URL(origin).hostname !== 'api.atlassian.com' ? origin : undefined;
  } catch {
    return undefined;
  }
}

interface ServerInfo {
  baseUrl?: string;
  displayUrl?: string;
}

/** The address people use for this site (custom domain first). Needs no scope. */
export async function readSiteOrigin(client: ProductClient): Promise<string | undefined> {
  try {
    const info = await client.jira<ServerInfo>(route`/rest/api/3/serverInfo`);
    return siteBase(info.displayUrl) ?? siteBase(info.baseUrl);
  } catch {
    return undefined;
  }
}

export function mapIssue(raw: RawIssue, siteOrigin?: string): { issue: JiraIssue; content: IssueContent } {
  const f = raw.fields ?? {};
  const base = siteOrigin ?? siteBase(raw.self);
  const text = [f.summary ?? '', adfToText(f.description)].filter(Boolean).join('\n\n');
  const issue: JiraIssue = {
    key: raw.key,
    summary: f.summary ?? '(no summary)',
    type: f.issuetype?.name ?? 'Issue',
    status: normaliseStatus(f.status),
    statusName: f.status?.name,
    priority: f.priority?.name ?? 'None',
    assignee: '',
    assigneeAccountId: f.assignee?.accountId,
    team: f.components?.[0]?.name ?? 'No component',
    dependsOn: dependencies(f.issuelinks),
    dueDate: f.duedate ?? undefined,
    updated: f.updated,
    url: base ? `${base}/browse/${raw.key}` : undefined,
  };
  return {
    issue,
    content: { key: raw.key, text, labels: f.labels ?? [], referencedKeys: extractIssueKeys(text).filter((k) => k !== raw.key) },
  };
}

interface SearchPage {
  issues: RawIssue[];
  nextPageToken?: string;
  isLast?: boolean;
}

/** Reads a project's issues, most recently updated first, up to MAX_ISSUES_PER_PROJECT. */
export async function readProjectIssues(client: ProductClient, projectKey: string, siteOrigin?: string) {
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;
  const fields = ISSUE_FIELDS.join(',');
  const raws: RawIssue[] = [];
  let token: string | undefined;
  let complete = false;
  while (raws.length < MAX_ISSUES_PER_PROJECT) {
    const page: SearchPage = token
      ? await client.jira(route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=${PAGE}&nextPageToken=${token}`)
      : await client.jira(route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=${PAGE}`);
    raws.push(...(page.issues ?? []));
    if (page.isLast || !page.nextPageToken || !page.issues?.length) {
      complete = true;
      break;
    }
    token = page.nextPageToken;
  }
  return { issues: raws.slice(0, MAX_ISSUES_PER_PROJECT).map((r) => mapIssue(r, siteOrigin)), complete };
}

export async function readIssue(client: ProductClient, key: string, siteOrigin?: string) {
  const raw = await client.jira<RawIssue>(route`/rest/api/3/issue/${key}?fields=${ISSUE_FIELDS.join(',')}`);
  return mapIssue(raw, siteOrigin);
}

interface ProjectPage {
  values: { key: string; name: string }[];
  isLast?: boolean;
}

/** Projects the client can browse, optionally limited to `keys`. Used for both the picker and permission checks. */
export async function readProjects(client: ProductClient, keys?: string[]): Promise<Pick<Project, 'key' | 'name'>[]> {
  const out: Pick<Project, 'key' | 'name'>[] = [];
  const unique = [...new Set(keys ?? [])];
  for (let startAt = 0; startAt < 1000; startAt += 50) {
    // Jira wants `keys` repeated (keys=PA&keys=PB). A comma-joined value
    // inside route`` is escaped into one key that matches nothing.
    const params = new URLSearchParams({ maxResults: '50', startAt: String(startAt) });
    if (unique.length) for (const k of unique) params.append('keys', k);
    else params.set('orderBy', 'name');
    const page: ProjectPage = await client.jira(route`/rest/api/3/project/search?${params}`);
    out.push(...(page.values ?? []).map((p) => ({ key: p.key, name: p.name })));
    if (page.isLast !== false || !page.values?.length) break;
  }
  return out;
}

interface UserPage {
  values?: { accountId: string; displayName?: string }[];
}

/** Display names for account ids. Nothing is stored. Names are looked up for each request. */
export async function readDisplayNames(client: ProductClient, accountIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = [...new Set(accountIds.filter(Boolean))].slice(0, 200);
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    // `accountId` repeats once per id. URLSearchParams handles the encoding.
    const params = new URLSearchParams({ maxResults: '50' });
    for (const id of chunk) params.append('accountId', id);
    const page = await client.jira<UserPage>(route`/rest/api/3/user/bulk?${params}`);
    for (const u of page.values ?? []) if (u.displayName) names.set(u.accountId, u.displayName);
  }
  return names;
}
