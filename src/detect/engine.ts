/**
 * SYNTRA Detect: the drift engine. A pure function from stored source
 * content to requirements, drift records and activity events.
 *
 * Everything here is deterministic and labelled Verified. AI explanations
 * are a separate, optional layer added later and never required for a drift
 * to exist.
 *
 * Lifecycle (one drift per requirement, id derived from the requirement id):
 *   new mismatch                    → open, `drift.detected`
 *   mismatch still there            → status kept; content refreshed
 *   dismissed, same mismatch        → stays dismissed
 *   dismissed, mismatch changed     → reopened
 *   resolved, mismatch back         → reopened
 *   active, mismatch gone           → resolved by SYNTRA
 */
import type {
  ActivityEvent,
  ConfluencePage,
  Decision,
  Drift,
  Evidence,
  JiraIssue,
  Requirement,
  Settings,
  Severity,
  SourceRef,
} from '../../static/dashboard/src/domain/types';
import type { PageContent } from '../ingest/confluence';
import type { IssueContent } from '../ingest/jira';
import { contentHash } from '../ingest/text';
import { extractRequirements, type ExtractedRequirement } from './extract';
import { itemCoverage, tokenIndex } from './match';

export interface DetectionInput {
  settings: Settings;
  now: string;
  pages: ConfluencePage[];
  pageContent: Map<string, PageContent>;
  issues: JiraIssue[];
  issueContent: Map<string, IssueContent>;
  decisions: Decision[];
  existing: Drift[];
  newId: () => string;
  /** Requirement id → Jira issues SYNTRA created for it from approved resolutions. */
  extraLinks?: Map<string, string[]>;
}

export interface DetectionOutput {
  requirements: Requirement[];
  /** Every drift after this run: new, refreshed, unchanged, and auto-resolved. */
  drifts: Drift[];
  events: ActivityEvent[];
  stats: { requirements: number; compared: number; drifting: number; untracked: number; opened: number; resolved: number; reopened: number };
}

const IN_FLIGHT = new Set(['In Progress', 'In Review', 'Done']);
const ACTIVE = new Set(['open', 'acknowledged', 'resolving']);
const MAX_EXCERPT = 280;

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const excerpt = (s: string) => (s.length > MAX_EXCERPT ? `${s.slice(0, MAX_EXCERPT - 1).trimEnd()}…` : s);

export const driftIdFor = (requirementId: string) => `d-${contentHash(`req:${requirementId}`)}`;
export const driftKeyFor = (driftId: string) => `DRF-${driftId.slice(2, 7).toUpperCase()}`;

function pageRef(p: ConfluencePage): SourceRef {
  return { kind: 'confluence', key: p.id, title: p.title, container: p.space, version: `v${p.version}`, lastUpdated: p.lastUpdated, updatedBy: '', updatedByAccountId: p.updatedByAccountId, url: p.url };
}
function issueRef(i: JiraIssue): SourceRef {
  return { kind: 'jira', key: i.key, title: i.summary, container: i.key.split('-')[0], lastUpdated: i.updated ?? '', updatedBy: '', updatedByAccountId: i.assigneeAccountId, url: i.url };
}

export function detect(input: DetectionInput): DetectionOutput {
  const { settings, now } = input;
  const issueByKey = new Map(input.issues.map((i) => [i.key, i]));
  const known = new Set(issueByKey.keys());

  // 1. Extract requirements from requirement pages.
  const extracted: { req: ExtractedRequirement; page: ConfluencePage }[] = [];
  for (const page of input.pages) {
    if (page.kind === 'decision') continue;
    const content = input.pageContent.get(page.id);
    if (!content?.blocks?.length) continue;
    for (const req of extractRequirements(page, content.blocks, known, settings.sensitivity)) extracted.push({ req, page });
  }

  // 1b. Issues that cite an explicit requirement id (e.g. "REQ-12") link to it.
  for (const { req } of extracted) {
    if (req.linkedVia !== 'none') continue;
    const base = req.id.split('.')[0];
    if (!/^(REQ|FR|NFR)-\d|^R\d/.test(base) || base.startsWith(`REQ-${req.pageId}`)) continue;
    const cite = new RegExp(`\\b${base.replace('-', '-?')}\\b`, 'i');
    const citing = [...input.issueContent.values()].filter((c) => cite.test(c.text)).map((c) => c.key);
    if (citing.length) {
      req.linkedIssueKeys = citing;
      req.linkedVia = 'issue';
    }
  }

  // 1c. Issues SYNTRA created from approved resolutions count as linked work for their requirement.
  const createdFor = new Map<string, string[]>();
  for (const { req } of extracted) {
    const extra = (input.extraLinks?.get(req.id) ?? []).filter((k) => known.has(k) && !req.linkedIssueKeys.includes(k));
    if (!extra.length) continue;
    req.linkedIssueKeys = [...req.linkedIssueKeys, ...extra];
    if (req.linkedVia === 'none') req.linkedVia = 'issue';
    createdFor.set(req.id, extra);
  }

  // Decision text, for escalation.
  const decisionIndex = input.decisions.map((d) => ({ d, index: tokenIndex(input.pageContent.get(d.pageId)?.text ?? `${d.title} ${d.summary}`) }));

  const existing = new Map(input.existing.map((d) => [d.id, d]));
  const requirements: Requirement[] = [];
  const next = new Map<string, Drift>();
  const events: ActivityEvent[] = [];
  const stats = { requirements: extracted.length, compared: 0, drifting: 0, untracked: 0, opened: 0, resolved: 0, reopened: 0 };
  const event = (type: ActivityEvent['type'], message: string, driftId: string): ActivityEvent => ({ id: input.newId(), at: now, type, actor: { name: 'SYNTRA', kind: 'syntra' }, message, driftId });

  for (const { req, page } of extracted) {
    const linked = req.linkedIssueKeys.map((k) => issueByKey.get(k)).filter((i): i is JiraIssue => !!i);
    if (linked.length === 0) {
      stats.untracked++;
      requirements.push({ id: req.id, title: req.title, pageId: page.id, status: 'untracked', linkedIssueKeys: [], items: req.items });
      continue;
    }
    stats.compared++;

    // 2. Compare items with the linked work.
    const index = tokenIndex(linked.map((i) => `${i.summary}\n${input.issueContent.get(i.key)?.text ?? ''}`).join('\n'));
    const coverage = req.items.map((item) => itemCoverage(item, index, settings.sensitivity));
    const covered = coverage.filter((c) => c.covered).map((c) => c.item);
    const missing = coverage.filter((c) => !c.covered).map((c) => c.item);
    const via = req.linkedVia === 'none' ? undefined : req.linkedVia;
    requirements.push({ id: req.id, title: req.title, pageId: page.id, status: missing.length ? 'drifting' : 'aligned', linkedIssueKeys: linked.map((i) => i.key), items: req.items, linkedVia: via });

    const id = driftIdFor(req.id);
    const prior = existing.get(id);
    if (missing.length === 0) {
      if (prior && ACTIVE.has(prior.status)) {
        next.set(id, { ...prior, status: 'resolved', statusNote: 'Resolved automatically: every requirement item now appears in the linked Jira work.', updatedAt: now });
        events.push(event('drift.resolved', `${prior.key} resolved: “${req.title}” is now fully covered by ${list(linked.map((i) => i.key))}.`, id));
        stats.resolved++;
      }
      continue;
    }
    stats.drifting++;

    // 3. Severity, by named rules.
    const reasons: string[] = [];
    let severity: Severity = 'warning';
    const inFlight = linked.filter((i) => IN_FLIGHT.has(i.status));
    const decisionHits = decisionIndex.filter(({ index: di }) => missing.some((m) => itemCoverage(m, di, 'aggressive').covered)).map(({ d }) => d);
    if (covered.length === 0 && req.linkedVia === 'page') {
      severity = 'info';
      reasons.push('None of the items appear in work linked only at page level, so the link may be too broad.');
    } else {
      if (inFlight.length) reasons.push(`Linked work is already ${inFlight.some((i) => i.status === 'Done') ? 'done or in progress' : 'in progress'}: ${list(inFlight.map((i) => `${i.key} (${i.statusName ?? i.status})`))}.`);
      if (decisionHits.length) reasons.push(`A decision log names a missing item: ${list(decisionHits.map((d) => `“${d.title}”`))}.`);
      if (reasons.length) severity = 'critical';
      else reasons.push('Linked work has not started, so the scope can still be corrected.');
    }

    // 4. Evidence: all quoted from the sources.
    const evidence: Evidence[] = [
      { id: `${id}-req`, provenance: 'verified', source: pageRef(page), excerpt: excerpt(req.statement), note: `Requirement lists ${req.items.length} ${req.items.length === 1 ? 'item' : 'items'}: ${list(req.items)}.` },
      ...linked.map((i): Evidence => {
        const own = coverage.filter((c) => itemCoverage(c.item, tokenIndex(`${i.summary}\n${input.issueContent.get(i.key)?.text ?? ''}`), settings.sensitivity).covered).map((c) => c.item);
        const not = req.items.filter((x) => !own.includes(x));
        return { id: `${id}-${i.key}`, provenance: 'verified', source: issueRef(i), excerpt: excerpt(input.issueContent.get(i.key)?.text || i.summary), note: `Mentions ${own.length ? list(own) : 'none of the items'}${not.length ? `; does not mention ${list(not)}` : ''}.` };
      }),
      ...decisionHits.map((d): Evidence => {
        const p = input.pages.find((x) => x.id === d.pageId);
        return { id: `${id}-${d.id}`, provenance: 'verified', source: p ? pageRef(p) : { kind: 'decision', key: d.id, title: d.title, container: '', lastUpdated: d.date, updatedBy: '' }, excerpt: excerpt(d.summary), note: `Decision log mentions ${list(missing.filter((m) => itemCoverage(m, tokenIndex(input.pageContent.get(d.pageId)?.text ?? d.summary), 'aggressive').covered))}.` };
      }),
    ];

    const fingerprint = `${[...missing].map((m) => m.toLowerCase()).sort().join('|')}#${linked.map((i) => i.key).sort().join(',')}`;
    const finding =
      `Compared ${req.items.length} ${req.items.length === 1 ? 'item' : 'items'} from “${req.title}” (${page.title}, v${page.version}) with ${list(linked.map((i) => i.key))}` +
      `${req.linkedVia === 'page' ? ' (linked on the page, not in this section)' : req.linkedVia === 'issue' ? ' (the issues cite this requirement)' : ''}. ` +
      `${covered.length ? `Found: ${list(covered)}. ` : ''}Not found: ${list(missing)}.` +
      (createdFor.has(req.id) ? ` Includes ${list(createdFor.get(req.id)!)}, created by SYNTRA from an approved resolution.` : '');

    const fresh: Drift = {
      id,
      key: prior?.key ?? driftKeyFor(id),
      title: `${list(missing)} required by “${page.title}” but missing from ${list(linked.map((i) => i.key))}`,
      severity,
      status: 'open',
      category: 'scope',
      project: linked[0].key.split('-')[0],
      detectedAt: prior?.detectedAt ?? now,
      updatedAt: prior?.fingerprint === fingerprint && prior.severity === severity ? prior.updatedAt : now,
      requirement: { source: pageRef(page), statement: excerpt(req.statement), items: req.items },
      implementation: { source: issueRef(linked[0]), statement: linked.map((i) => `${i.key}: ${i.summary}`).join('\n'), items: covered },
      finding,
      severityReasons: reasons,
      explanation: prior?.fingerprint === fingerprint ? prior.explanation : undefined,
      evidence,
      impactedIssueKeys: linked.map((i) => i.key),
      relatedPageIds: [page.id],
      decisionIds: decisionHits.map((d) => d.id),
      resolutionId: prior?.resolutionId,
      requirementId: req.id,
      fingerprint,
    };

    // 5. Lifecycle against the previous record.
    if (!prior) {
      next.set(id, fresh);
      events.push(event('drift.detected', `Detected ${severity} drift ${fresh.key}: ${fresh.title}.`, id));
      stats.opened++;
    } else if (prior.status === 'dismissed' && prior.fingerprint === fingerprint) {
      next.set(id, { ...fresh, status: 'dismissed', statusNote: prior.statusNote });
    } else if (prior.status === 'dismissed' || prior.status === 'resolved') {
      next.set(id, { ...fresh, status: 'open', statusNote: prior.status === 'dismissed' ? 'Reopened: what is missing has changed since it was dismissed.' : 'Reopened: the mismatch came back.', updatedAt: now });
      events.push(event('drift.reopened', `${fresh.key} reopened: ${fresh.title}.`, id));
      stats.reopened++;
    } else {
      next.set(id, { ...fresh, status: prior.status, statusNote: prior.statusNote });
    }
  }

  // 6. Drifts whose requirement or links are gone.
  const seenReq = new Set(extracted.map((e) => e.req.id));
  for (const prior of input.existing) {
    if (next.has(prior.id)) continue;
    // Pages SYNTRA did not read (removed label, deleted, unwatched) close their drifts; untracked requirements too.
    if (ACTIVE.has(prior.status) && prior.requirementId && (!seenReq.has(prior.requirementId) || requirements.find((r) => r.id === prior.requirementId)?.status === 'untracked')) {
      next.set(prior.id, { ...prior, status: 'resolved', statusNote: 'Resolved automatically: the requirement or its linked Jira work is no longer in the sources SYNTRA reads.', updatedAt: now });
      events.push(event('drift.resolved', `${prior.key} closed: its requirement or linked work is no longer in SYNTRA's sources.`, prior.id));
      stats.resolved++;
    } else {
      next.set(prior.id, prior);
    }
  }

  return { requirements, drifts: [...next.values()], events, stats };
}
