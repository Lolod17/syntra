/**
 * SYNTRA DETECT — deterministic scope comparison.
 *
 * This is the "verified" half of drift detection: given the scope items a
 * requirement declares and the scope items an implementation ticket covers,
 * compute exactly what is missing and what was added. No AI is involved, so
 * the output is reproducible and can be shown as a verified finding.
 *
 * Phase 4 will feed this from real Confluence/Jira content; the extraction of
 * items from free text is where the LLM helps, and that step is labelled as a
 * hypothesis until a human confirms it.
 */

export interface ScopeComparison {
  matched: string[];
  /** In the requirement but not in the implementation. */
  missing: string[];
  /** In the implementation but not in the requirement. */
  extra: string[];
  /** 0..1 share of requirement items covered by the implementation. */
  coverage: number;
}

const ALIASES: Record<string, string> = {
  'master card': 'mastercard',
  'pay pal': 'paypal',
  '2fa': 'two-factor authentication',
  mfa: 'two-factor authentication',
  'sign in': 'login',
  'log in': 'login',
};

export function normaliseItem(item: string): string {
  const base = item
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return ALIASES[base] ?? base;
}

export function compareScope(requirementItems: string[], implementationItems: string[]): ScopeComparison {
  const impl = new Map<string, string>();
  for (const item of implementationItems) impl.set(normaliseItem(item), item);

  const req = new Map<string, string>();
  for (const item of requirementItems) req.set(normaliseItem(item), item);

  const matched: string[] = [];
  const missing: string[] = [];
  for (const [key, original] of req) {
    if (impl.has(key)) matched.push(original);
    else missing.push(original);
  }
  const extra = [...impl].filter(([key]) => !req.has(key)).map(([, original]) => original);
  const coverage = req.size === 0 ? 1 : matched.length / req.size;
  return { matched, missing, extra, coverage };
}

export function isAligned(c: ScopeComparison): boolean {
  return c.missing.length === 0 && c.extra.length === 0;
}
