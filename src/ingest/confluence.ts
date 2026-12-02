import { route } from '@forge/api';
import type { ConfluencePage, Decision } from '../../static/dashboard/src/domain/types';
import type { ProductClient } from './client';
import { contentHash, extractIssueKeys, firstParagraph, storageToBlocks, storageToText, type Block } from './text';

export const MAX_PAGES_PER_LABEL = 100;
/** Bodies above this are cut before storage (KVS values must stay under 240 KiB). */
export const MAX_TEXT_CHARS = 50_000;

export interface RawPage {
  id: string;
  title?: string;
  spaceId?: string;
  authorId?: string;
  version?: { number?: number; createdAt?: string; authorId?: string };
  body?: { storage?: { value?: string } };
  labels?: { results?: { name?: string }[] };
  _links?: { webui?: string };
}

export interface PageContent {
  id: string;
  text: string;
  hash: string;
  truncated: boolean;
  linkedIssueKeys: string[];
  /** Page structure for requirement extraction. */
  blocks: Block[];
}

interface CqlPage {
  results?: { content?: { id?: string } }[];
  _links?: { next?: string };
}

/**
 * Ids of current pages that carry `label`. Uses CQL search: the v2 API can't
 * look a label up by name. The label is validated by the settings rules,
 * and the CQL string is URL-encoded by `route`.
 */
export async function searchLabelledPageIds(client: ProductClient, label: string) {
  const cql = `type = page AND label = "${label}"`;
  const ids: string[] = [];
  let start = 0;
  let complete = false;
  while (ids.length < MAX_PAGES_PER_LABEL) {
    const page = await client.confluence<CqlPage>(route`/wiki/rest/api/search?cql=${cql}&limit=50&start=${start}`);
    const batch = (page.results ?? []).map((r) => r.content?.id).filter((id): id is string => typeof id === 'string');
    ids.push(...batch);
    if (!page._links?.next || batch.length === 0) {
      complete = true;
      break;
    }
    start += batch.length;
  }
  return { ids: [...new Set(ids)].slice(0, MAX_PAGES_PER_LABEL), complete };
}

export async function readPage(client: ProductClient, id: string): Promise<RawPage> {
  return client.confluence<RawPage>(route`/wiki/api/v2/pages/${id}?body-format=storage&include-labels=true`);
}

interface SpacePage {
  results?: { id: string; key: string }[];
}

/** Space ids → keys. Called as a user, the result has only the spaces that user can view. */
export async function readSpaceKeys(client: ProductClient, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 50) {
    const params = new URLSearchParams({ limit: '250' });
    for (const id of unique.slice(i, i + 50)) params.append('ids', id);
    const page = await client.confluence<SpacePage>(route`/wiki/api/v2/spaces?${params}`);
    for (const s of page.results ?? []) out.set(s.id, s.key);
  }
  return out;
}

/** Space keys the client can view, of the given keys. */
export async function readVisibleSpaceKeys(client: ProductClient, keys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += 50) {
    const params = new URLSearchParams({ limit: '250' });
    for (const k of unique.slice(i, i + 50)) params.append('keys', k);
    const page = await client.confluence<SpacePage>(route`/wiki/api/v2/spaces?${params}`);
    for (const s of page.results ?? []) out.add(s.key);
  }
  return out;
}

export const pageLabels = (raw: RawPage) => (raw.labels?.results ?? []).map((l) => l.name).filter((n): n is string => !!n);

export function mapPage(raw: RawPage, spaceKey: string, kind: 'requirements' | 'decision', siteOrigin?: string) {
  const storage = raw.body?.storage?.value ?? '';
  const full = storageToText(storage);
  const truncated = full.length > MAX_TEXT_CHARS;
  const text = truncated ? full.slice(0, MAX_TEXT_CHARS) : full;
  const linkedIssueKeys = extractIssueKeys(full);
  const page: ConfluencePage = {
    id: raw.id,
    title: raw.title ?? '(untitled)',
    space: spaceKey,
    version: raw.version?.number ?? 1,
    lastUpdated: raw.version?.createdAt ?? new Date(0).toISOString(),
    updatedBy: '',
    updatedByAccountId: raw.version?.authorId ?? raw.authorId,
    requirementIds: [],
    kind,
    linkedIssueKeys,
    url: siteOrigin && raw._links?.webui ? `${siteOrigin}/wiki${raw._links.webui}` : undefined,
  };
  const content: PageContent = { id: raw.id, text, hash: contentHash(full), truncated, linkedIssueKeys, blocks: storageToBlocks(storage, MAX_TEXT_CHARS) };
  return { page, content };
}

/** A decision-log page becomes one Decision. Its summary is the first paragraph of the page as written, with no AI involved. */
export function decisionFrom(page: ConfluencePage, content: PageContent): Decision {
  return {
    id: `DEC-${page.id}`,
    title: page.title,
    date: page.lastUpdated,
    owner: '',
    ownerAccountId: page.updatedByAccountId,
    pageId: page.id,
    summary: firstParagraph(content.text),
  };
}
