/**
 * Requirement extraction. Deterministic rules over page structure: no AI,
 * same input gives the same output. The rules are documented for users
 * (docs/DETECTION.md), so a PM can see why something was or wasn't read as
 * a requirement.
 *
 *  1. Headings split a requirements page into sections. Content before the
 *     first heading forms a section named after the page.
 *  2. A section is a requirement when it has at least one scope item.
 *  3. Scope items are short list items, task items, or first-column table
 *     cells. "Short" depends on sensitivity. Comma lists such as
 *     "Visa, Mastercard and PayPal" are split when every part is short.
 *  4. A heading that starts with an ID (REQ-12, FR-3, NFR-1, R7) keeps that ID.
 *     Otherwise the ID is derived from the page id and heading text, so it
 *     stays stable when other sections move.
 *  5. Jira issues linked inside the section are used for comparison. If the
 *     section links none, the issues linked anywhere on the page are used,
 *     and that is recorded as `linkedVia: 'page'`.
 */
import type { Settings } from '../../static/dashboard/src/domain/types';
import type { Block } from '../ingest/text';
import { contentHash, extractIssueKeys } from '../ingest/text';

export interface ExtractedRequirement {
  id: string;
  title: string;
  pageId: string;
  items: string[];
  /** The section as written, capped, for evidence. */
  statement: string;
  linkedIssueKeys: string[];
  linkedVia: 'section' | 'page' | 'issue' | 'none';
}

export const MAX_ITEM_WORDS: Record<Settings['sensitivity'], number> = { conservative: 4, balanced: 6, aggressive: 10 };
const MAX_ITEMS_PER_REQUIREMENT = 40;
const EXPLICIT_ID = /^\s*((?:REQ|FR|NFR)-?\d{1,5}|R\d{1,5})\b[\s:.\-–—]*/i;
const ISSUE_KEY_ONLY = /\b[A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,6}\b/g;

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/** Cleans a candidate item. Returns the items it yields (0..n). */
export function itemsFrom(text: string, maxWords: number): string[] {
  let t = text.replace(ISSUE_KEY_ONLY, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  // "Supported methods: Visa, Mastercard" → the part after the colon carries the items.
  const colon = t.indexOf(':');
  if (colon > 0 && colon < t.length - 1 && words(t.slice(0, colon)).length <= 4) t = t.slice(colon + 1).trim();
  t = t.replace(/^[-–—•*\s]+/, '').replace(/[.;,!?\s]+$/, '');
  if (!t || !/[\p{L}\p{N}]/u.test(t)) return [];
  const parts = t.split(/\s*,\s*|\s+(?:and|or|&)\s+/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1 && parts.every((p) => words(p).length <= 3)) return parts;
  return words(t).length <= maxWords ? [t] : [];
}

export function extractRequirements(
  page: { id: string; title: string },
  blocks: Block[],
  knownIssueKeys: Set<string>,
  sensitivity: Settings['sensitivity'],
): ExtractedRequirement[] {
  const maxWords = MAX_ITEM_WORDS[sensitivity];
  const sections: { heading: string; blocks: Block[] }[] = [{ heading: page.title, blocks: [] }];
  for (const b of blocks) {
    if (b.type === 'heading') sections.push({ heading: b.text, blocks: [] });
    else sections[sections.length - 1].blocks.push(b);
  }

  const known = (keys: string[]) => keys.filter((k) => knownIssueKeys.has(k));
  const pageKeys = known(extractIssueKeys(blocks.map((b) => b.text).join('\n')));
  const usedIds = new Set<string>();
  const out: ExtractedRequirement[] = [];

  for (const section of sections) {
    const items: string[] = [];
    for (const b of section.blocks) {
      const candidate = b.type === 'item' || (b.type === 'cell' && b.col === 0 && !b.header);
      if (candidate) for (const i of itemsFrom(b.text, maxWords)) if (!items.some((x) => x.toLowerCase() === i.toLowerCase())) items.push(i);
    }
    if (items.length === 0) continue;

    const explicit = EXPLICIT_ID.exec(section.heading);
    const title = (explicit ? section.heading.slice(explicit[0].length) : section.heading).trim() || section.heading;
    let id = explicit ? explicit[1].toUpperCase().replace(/^(REQ|FR|NFR)(\d)/, '$1-$2') : `REQ-${page.id}-${contentHash(section.heading.toLowerCase())}`;
    // IDs must be unique per page (two sections can share a heading).
    if (explicit) id = `${id}.${page.id}`;
    while (usedIds.has(id)) id = `${id}x`;
    usedIds.add(id);

    const sectionText = [section.heading, ...section.blocks.map((b) => b.text)].join('\n');
    const sectionKeys = known(extractIssueKeys(sectionText));
    const linkedIssueKeys = sectionKeys.length ? sectionKeys : pageKeys;
    out.push({
      id,
      title,
      pageId: page.id,
      items: items.slice(0, MAX_ITEMS_PER_REQUIREMENT),
      statement: sectionText.length > 600 ? `${sectionText.slice(0, 599)}…` : sectionText,
      linkedIssueKeys,
      linkedVia: sectionKeys.length ? 'section' : pageKeys.length ? 'page' : 'none',
    });
  }
  return out;
}
