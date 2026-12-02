/**
 * Turns Atlassian content formats into plain text, and finds Jira issue keys
 * in it. These functions are pure and deterministic. Their output is what the
 * Phase 4 detection engine compares, so all of it counts as source-verified.
 */

/** Jira issue key, e.g. PAY-214. A project key is 2–10 uppercase letters/digits starting with a letter. */
const ISSUE_KEY = /\b([A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,6})\b/g;

export function extractIssueKeys(text: string): string[] {
  return [...new Set([...text.matchAll(ISSUE_KEY)].map((m) => m[1]))];
}

type AdfNode = { type?: string; text?: string; content?: AdfNode[]; attrs?: Record<string, unknown> };
const ADF_BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock', 'tableRow', 'panel', 'rule', 'mediaSingle']);

/** Atlassian Document Format (Jira descriptions) → text, one block per line. */
export function adfToText(doc: unknown): string {
  if (!doc || typeof doc !== 'object') return typeof doc === 'string' ? doc : '';
  const out: string[] = [];
  const walk = (n: AdfNode, depth: number) => {
    if (depth > 40) return; // malformed or hostile nesting
    if (n.type === 'text' && typeof n.text === 'string') out.push(n.text);
    else if (n.type === 'hardBreak') out.push('\n');
    else if (n.type === 'inlineCard' || n.type === 'blockCard') out.push(` ${String(n.attrs?.url ?? '')} `);
    else if (n.type === 'mention') out.push(String(n.attrs?.text ?? ''));
    else if (n.type === 'tableCell' || n.type === 'tableHeader') out.push(' | ');
    for (const c of n.content ?? []) walk(c, depth + 1);
    if (n.type && ADF_BLOCKS.has(n.type)) out.push('\n');
  };
  walk(doc as AdfNode, 0);
  return tidy(out.join(''));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * Confluence storage format (XHTML) → text. Jira issue macros are kept as
 * their issue key so links between pages and issues survive. Never rendered
 * as HTML, only read as text.
 */
export function storageToText(xhtml: string): string {
  if (typeof xhtml !== 'string') return '';
  const s = xhtml
    // Jira issue macro: <ac:structured-macro ac:name="jira">…<ac:parameter ac:name="key">PAY-1</ac:parameter>…
    .replace(/<ac:structured-macro[^>]*ac:name="jira"[^>]*>([\s\S]*?)<\/ac:structured-macro>/gi, (_m, inner: string) => {
      const key = /<ac:parameter[^>]*ac:name="key"[^>]*>([^<]*)<\/ac:parameter>/i.exec(inner)?.[1];
      return key ? ` ${key.trim()} ` : ' ';
    })
    // Drop other macro parameters (config, not content).
    .replace(/<ac:parameter[\s\S]*?<\/ac:parameter>/gi, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    // Keep link targets: they often carry Jira URLs (…/browse/PAY-214).
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<\/(p|h[1-6]|li|tr|div|blockquote|pre|table|ul|ol)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
  return tidy(decodeEntities(s));
}

function tidy(s: string): string {
  return s
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Stable short hash (FNV-1a) so unchanged content can be skipped on re-sync. */
export function contentHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** First non-empty paragraph, capped, for decision summaries. */
export function firstParagraph(text: string, max = 280): string {
  const p = text.split(/\n+/).map((l) => l.trim()).find((l) => l.length > 20 && !l.startsWith('|')) ?? text.trim();
  return p.length > max ? `${p.slice(0, max - 1).trimEnd()}…` : p;
}

/** A structural unit of a Confluence page, in document order. */
export interface Block {
  type: 'heading' | 'item' | 'para' | 'cell';
  text: string;
  /** Heading level 1–6. */
  level?: number;
  /** Table cells: column index, and whether it is a header cell. */
  col?: number;
  header?: boolean;
}

const BLOCK_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'p', 'td', 'th', 'ac:task-body']);
const MAX_BLOCKS = 2000;

/**
 * Confluence storage format → ordered blocks (headings, list items,
 * paragraphs, table cells). Used for requirement extraction, where
 * structure matters. A tolerant tokenizer, not an HTML renderer: nothing is
 * executed or rendered, and malformed nesting just closes open blocks.
 */
export function storageToBlocks(xhtml: string, maxChars = 50_000): Block[] {
  if (typeof xhtml !== 'string') return [];
  const src = xhtml
    .replace(/<ac:structured-macro[^>]*ac:name="jira"[^>]*>([\s\S]*?)<\/ac:structured-macro>/gi, (_m, inner: string) => {
      const key = /<ac:parameter[^>]*ac:name="key"[^>]*>([^<]*)<\/ac:parameter>/i.exec(inner)?.[1];
      return key ? ` ${key.trim()} ` : ' ';
    })
    .replace(/<ac:parameter[\s\S]*?<\/ac:parameter>/gi, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\s[^>]*href="([^"]*\/browse\/[A-Z][A-Z0-9_]+-\d+)[^"]*"[^>]*>/gi, ' $1 ');

  type Frame = { tag: string; buf: string; col?: number; header?: boolean };
  const stack: Frame[] = [];
  const blocks: Block[] = [];
  let chars = 0;
  let col = -1;

  const emit = (f: Frame) => {
    const text = tidy(decodeEntities(f.buf)).replace(/\s*\n\s*/g, ' ');
    f.buf = '';
    if (!text || blocks.length >= MAX_BLOCKS || chars >= maxChars) return;
    chars += text.length;
    const inItem = stack.some((s) => s.tag === 'li' || s.tag === 'ac:task-body');
    if (/^h[1-6]$/.test(f.tag)) blocks.push({ type: 'heading', text, level: Number(f.tag[1]) });
    else if (f.tag === 'li' || f.tag === 'ac:task-body' || (f.tag === 'p' && inItem)) blocks.push({ type: 'item', text });
    else if (f.tag === 'td' || f.tag === 'th') blocks.push({ type: 'cell', text, col: f.col, header: f.header });
    else blocks.push({ type: 'para', text });
  };

  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)[^>]*?(\/?)>|([^<]+)/g;
  for (const m of src.matchAll(re)) {
    const [, closing, rawTag, selfClosing, text] = m;
    if (text !== undefined) {
      if (stack.length) stack[stack.length - 1].buf += text;
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (tag === 'tr' && !closing) col = -1;
    if (tag === 'br' && stack.length) {
      stack[stack.length - 1].buf += '\n';
      continue;
    }
    if (!BLOCK_TAGS.has(tag) || selfClosing) continue;
    if (!closing) {
      // Flush the parent's own text first, so blocks stay in document order.
      if (stack.length) emit(stack[stack.length - 1]);
      const frame: Frame = { tag, buf: '' };
      if (tag === 'td' || tag === 'th') {
        col += 1;
        frame.col = col;
        frame.header = tag === 'th';
      }
      stack.push(frame);
    } else {
      const at = stack.map((f) => f.tag).lastIndexOf(tag);
      if (at === -1) continue;
      while (stack.length > at) {
        const f = stack.pop()!;
        emit(f);
      }
    }
  }
  while (stack.length) emit(stack.pop()!);
  return blocks;
}
