/**
 * Does a requirement item appear in the linked Jira work? Token-based,
 * deterministic and explainable. An item counts as covered when enough of
 * its significant words appear in the issues' text, after the same
 * normalisation and aliases the comparator uses.
 */
import { normaliseItem } from '../../static/dashboard/src/domain/detect';
import type { Settings } from '../../static/dashboard/src/domain/types';

/** Share of an item's significant words that must appear for it to count as covered. */
export const COVERAGE_THRESHOLD: Record<Settings['sensitivity'], number> = { conservative: 0.5, balanced: 0.75, aggressive: 1 };

const STOPWORDS = new Set(
  'a an the and or of to for in on at by with from as is are be must should shall will can may via per into using use support supports supported allow allows enable enables user users'.split(' '),
);

/** Lowercase, aliases applied, light plural stemming. */
function stem(w: string) {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function significantTokens(text: string): string[] {
  return normaliseItem(text)
    .split(/[\s-]+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem);
}

/** Token set for a body of text, with multi-word aliases (e.g. "master card") folded first. */
export function tokenIndex(text: string): Set<string> {
  const folded = text
    .toLowerCase()
    .replace(/\bmaster\s+card\b/g, 'mastercard')
    .replace(/\bpay\s+pal\b/g, 'paypal')
    .replace(/\b(2fa|mfa)\b/g, 'two-factor authentication')
    .replace(/\b(sign|log)\s+in\b/g, 'login');
  return new Set(significantTokens(folded.replace(/[^\p{L}\p{N}\s-]/gu, ' ')));
}

export interface ItemCoverage {
  item: string;
  covered: boolean;
  /** 0..1 share of significant words found. */
  score: number;
}

export function itemCoverage(item: string, index: Set<string>, sensitivity: Settings['sensitivity']): ItemCoverage {
  const tokens = [...new Set(significantTokens(item))];
  if (tokens.length === 0) return { item, covered: true, score: 1 };
  const found = tokens.filter((t) => index.has(t)).length;
  const score = found / tokens.length;
  return { item, covered: score >= COVERAGE_THRESHOLD[sensitivity], score };
}
