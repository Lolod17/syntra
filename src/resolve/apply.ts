/**
 * SYNTRA Resolve: applies approved changes, as the approving user (asUser), so
 * Jira and Confluence enforce that person's own permissions and record them
 * as the author. Only additive operations exist: create an issue, add a
 * comment, add an issue link.
 *
 * Changes run one at a time and each records its own result, so a partial
 * failure is visible and can be retried without repeating what worked.
 */
import { route } from '@forge/api';
import type { ChangeOp, ChangeResult, ProposedChange } from '../../static/dashboard/src/domain/types';
import { isStatus, ProductHttpError, type ProductClient } from '../ingest/client';

const URL_RE = /(https?:\/\/[^\s<>"]+)/g;

/** Plain text → Atlassian Document Format. Blank lines split paragraphs; URLs become links. */
export function toAdf(text: string) {
  const paragraphs = text.split(/\n{2,}/).map((para) => {
    const content: Record<string, unknown>[] = [];
    para.split('\n').forEach((line, i) => {
      if (i > 0) content.push({ type: 'hardBreak' });
      for (const part of line.split(URL_RE)) {
        if (!part) continue;
        content.push(/^https?:\/\//.test(part) ? { type: 'text', text: part, marks: [{ type: 'link', attrs: { href: part } }] } : { type: 'text', text: part });
      }
    });
    return { type: 'paragraph', content };
  });
  return { type: 'doc', version: 1, content: paragraphs };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text → Confluence storage format. */
export function toStorage(text: string) {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.split('\n').map((line) => escapeHtml(line).replace(URL_RE, (u) => `<a href="${u}">${u}</a>`)).join('<br />')}</p>`)
    .join('');
}

function failure(e: unknown, product: 'Jira' | 'Confluence'): string {
  if (isStatus(e, 401, 403)) return `You don't have permission to do this in ${product}.`;
  if (isStatus(e, 404)) return `${product} could not find the target. It may have been moved or deleted.`;
  if (isStatus(e, 400)) return `${product} rejected the request. The project may require fields SYNTRA doesn't fill; create it manually.`;
  if (e instanceof ProductHttpError) return `${product} returned an error (${e.status}). Try again.`;
  console.error('[syntra] apply failed', e);
  return `Could not reach ${product}. Try again.`;
}

interface IssueType {
  id: string;
  name: string;
  subtask?: boolean;
  hierarchyLevel?: number;
}

/** Prefers "Task", then any standard (non-subtask, level 0) type. */
async function pickIssueType(client: ProductClient, projectKey: string): Promise<IssueType | undefined> {
  const page = await client.jira<{ issueTypes?: IssueType[] }>(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
  const types = (page.issueTypes ?? []).filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  return types.find((t) => t.name.toLowerCase() === 'task') ?? types[0];
}

async function linkRelates(client: ProductClient, from: string, to: string): Promise<boolean> {
  try {
    const { issueLinkTypes = [] } = await client.jira<{ issueLinkTypes?: { name: string; outward?: string }[] }>(route`/rest/api/3/issueLinkType`);
    const type = issueLinkTypes.find((t) => t.name.toLowerCase() === 'relates' || t.outward?.toLowerCase() === 'relates to');
    if (!type) return false;
    await client.jira(route`/rest/api/3/issueLink`, { method: 'POST', body: { type: { name: type.name }, inwardIssue: { key: to }, outwardIssue: { key: from } } });
    return true;
  } catch (e) {
    console.warn('[syntra] issue link failed', e instanceof Error ? e.message : e);
    return false;
  }
}

async function applyOne(client: ProductClient, op: ChangeOp, siteOrigin: string | undefined, created: Map<string, string>): Promise<Omit<ChangeResult, 'changeId' | 'at'>> {
  const site = siteOrigin ?? '';
  switch (op.type) {
    case 'jira-create': {
      try {
        const type = await pickIssueType(client, op.projectKey);
        if (!type) return { state: 'failed', message: `Project ${op.projectKey} has no issue type SYNTRA can create.` };
        const out = await client.jira<{ key: string }>(route`/rest/api/3/issue`, {
          method: 'POST',
          body: { fields: { project: { key: op.projectKey }, issuetype: { id: type.id }, summary: op.summary, description: toAdf(op.description) } },
        });
        if (op.linkTo) created.set(op.linkTo, out.key);
        const linked = op.linkTo ? await linkRelates(client, out.key, op.linkTo) : true;
        return {
          state: 'applied',
          createdKey: out.key,
          url: site ? `${site}/browse/${out.key}` : undefined,
          message: `Created ${out.key} (${type.name})${op.linkTo ? (linked ? `, linked to ${op.linkTo}` : `. Could not link it to ${op.linkTo}; link it manually`) : ''}.`,
        };
      } catch (e) {
        return { state: 'failed', message: failure(e, 'Jira') };
      }
    }
    case 'jira-comment': {
      const tracked = created.get(op.issueKey);
      const text = tracked ? `${op.text}\n\nTracked in ${tracked}.` : op.text;
      try {
        const out = await client.jira<{ id: string }>(route`/rest/api/3/issue/${op.issueKey}/comment`, { method: 'POST', body: { body: toAdf(text) } });
        return { state: 'applied', url: site ? `${site}/browse/${op.issueKey}?focusedCommentId=${out.id}` : undefined, message: `Commented on ${op.issueKey}.` };
      } catch (e) {
        return { state: 'failed', message: failure(e, 'Jira') };
      }
    }
    case 'confluence-comment': {
      try {
        const out = await client.confluence<{ id: string; _links?: { webui?: string } }>(route`/wiki/api/v2/footer-comments`, {
          method: 'POST',
          body: { pageId: op.pageId, body: { representation: 'storage', value: toStorage(op.text) } },
        });
        return { state: 'applied', url: site && out._links?.webui ? `${site}/wiki${out._links.webui}` : undefined, message: 'Commented on the requirement page.' };
      } catch (e) {
        return { state: 'failed', message: failure(e, 'Confluence') };
      }
    }
  }
}

/**
 * Applies `changes` in a safe order (issues first, so comments can name the
 * new issue). Changes already applied in `previous` are skipped and kept.
 */
export async function applyChanges(
  client: ProductClient,
  changes: ProposedChange[],
  previous: ChangeResult[],
  siteOrigin: string | undefined,
  now: () => string,
): Promise<ChangeResult[]> {
  const done = new Map(previous.filter((r) => r.state === 'applied').map((r) => [r.changeId, r]));
  const created = new Map<string, string>();
  for (const r of done.values()) {
    const op = changes.find((c) => c.id === r.changeId)?.op;
    if (op?.type === 'jira-create' && op.linkTo && r.createdKey) created.set(op.linkTo, r.createdKey);
  }
  const order = { 'jira-create': 0, 'jira-comment': 1, 'confluence-comment': 2 } as const;
  const todo = changes.filter((c) => c.op && !done.has(c.id)).sort((a, b) => order[a.op!.type] - order[b.op!.type]);
  const results = [...done.values()];
  for (const c of todo) results.push({ changeId: c.id, at: now(), ...(await applyOne(client, c.op!, siteOrigin, created)) });
  return changes.filter((c) => results.some((r) => r.changeId === c.id)).map((c) => results.find((r) => r.changeId === c.id)!);
}

export function applyStateOf(results: ChangeResult[]): 'applied' | 'partial' | 'failed' {
  const ok = results.filter((r) => r.state === 'applied').length;
  return ok === results.length ? 'applied' : ok === 0 ? 'failed' : 'partial';
}
