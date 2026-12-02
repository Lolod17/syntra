/**
 * Rovo actions (manifest module `action`, actionVerb GET) used by the SYNTRA
 * Rovo agent. They only read. Every answer keeps SYNTRA's two labels apart:
 *
 *   verified        rule-based findings quoted from Jira and Confluence
 *   aiHypothesis    an optional Forge LLM explanation, or null
 *
 * Access is fail-closed. The caller is taken from the Forge-supplied context,
 * never from inputs, and the same per-viewer filter as the dashboard runs
 * with the caller's own Jira/Confluence permissions (asUser). If those cannot
 * be checked, the action returns no drift data.
 */
import type { ViewerAccess } from '../access';
import type { ProductClient } from '../ingest/client';
import { SyntraService } from '../service';
import type { Store } from '../storage/store';
import type { Drift, Severity, Snapshot } from '../../static/dashboard/src/domain/types';

export interface RovoDeps {
  store: Store;
  userClient: () => ProductClient;
  access: (asUser: ProductClient) => ViewerAccess;
}

type Payload = Record<string, unknown> & { context?: { jira?: { issueKey?: unknown } } };
type Context = { principal?: { accountId?: unknown }; accountId?: unknown } | undefined;

const MAX_LIST = 20;
const DRIFT_KEY = /^DRF-[A-Z0-9]{5}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,6}$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,19}$/;
const SEVERITIES: Severity[] = ['critical', 'warning', 'info'];
const ACTIVE = new Set(['open', 'acknowledged', 'resolving']);
const ORDER = { critical: 0, warning: 1, info: 2 } as const;

const LABELS = {
  verified: 'Verified: found by SYNTRA’s rules and quoted from Jira and Confluence.',
  aiHypothesis: 'AI hypothesis: written by a model from the verified evidence. Not checked; review before acting.',
};

export const ACCESS_UNAVAILABLE = {
  error: 'SYNTRA could not confirm what you are allowed to see, so it returned no drift data. Open SYNTRA in Jira to grant access, then ask again.',
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function accountIdFrom(context: Context): string | undefined {
  const id = context?.principal?.accountId ?? context?.accountId;
  return typeof id === 'string' && id ? id : undefined;
}

/** The viewer's filtered snapshot, or undefined when access can't be established. */
async function viewerSnapshot(deps: RovoDeps, context: Context): Promise<Snapshot | undefined> {
  const accountId = accountIdFrom(context);
  if (!accountId) return undefined;
  try {
    const svc = new SyntraService(deps.store, { access: deps.access(deps.userClient()) });
    return await svc.snapshot({ accountId });
  } catch (e) {
    console.warn('[syntra] rovo access check failed', e instanceof Error ? e.message : e);
    return undefined;
  }
}

function summary(d: Drift) {
  return {
    key: d.key,
    title: d.title,
    severity: d.severity,
    status: d.status,
    project: d.project,
    missingItems: d.requirement.items.filter((i) => !d.implementation.items.includes(i)),
    linkedIssues: d.impactedIssueKeys,
    requirementPage: d.requirement.source.title,
  };
}

function detail(d: Drift, s: Snapshot) {
  const resolution = d.resolutionId ? s.resolutions.find((r) => r.id === d.resolutionId) : undefined;
  return {
    labels: LABELS,
    verified: {
      ...summary(d),
      finding: d.finding ?? null,
      severityReasons: d.severityReasons ?? [],
      requirementItems: d.requirement.items,
      itemsFoundInJira: d.implementation.items,
      requirementSource: { title: d.requirement.source.title, url: d.requirement.source.url ?? null, version: d.requirement.source.version ?? null },
      evidence: d.evidence
        .filter((e) => e.provenance === 'verified')
        .map((e) => ({ source: `${e.source.kind}:${e.source.key}`, title: e.source.title, url: e.source.url ?? null, quote: e.excerpt, note: e.note })),
      statusNote: d.statusNote ?? null,
      resolution: resolution ? { status: resolution.status, decidedBy: resolution.decidedBy ?? null } : null,
    },
    aiHypothesis: d.explanation ? { text: d.explanation.text, confidence: d.explanation.confidence, model: d.explanation.model ?? null, generatedAt: d.explanation.generatedAt } : null,
  };
}

/** list-drifts: open drifts the caller can see, most severe first. */
export async function listDrifts(deps: RovoDeps, payload: Payload, context: Context) {
  const project = str(payload?.project).toUpperCase();
  const severity = str(payload?.severity).toLowerCase();
  if (project && !PROJECT_KEY.test(project)) return { error: 'Project must be a Jira project key, such as PAY.' };
  if (severity && !SEVERITIES.includes(severity as Severity)) return { error: 'Severity must be critical, warning or info.' };
  const includeClosed = str(payload?.includeClosed).toLowerCase() === 'true';

  const s = await viewerSnapshot(deps, context);
  if (!s) return ACCESS_UNAVAILABLE;
  const all = s.drifts
    .filter((d) => (includeClosed || ACTIVE.has(d.status)) && (!project || d.project === project) && (!severity || d.severity === severity))
    .sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || b.detectedAt.localeCompare(a.detectedAt));
  return {
    labels: LABELS,
    workspace: {
      lastScanAt: s.lastScanAt,
      requirements: s.detection?.requirements ?? s.requirements.length,
      requirementsWithoutJiraWork: s.requirements.filter((r) => r.status === 'untracked').length,
    },
    total: all.length,
    shown: Math.min(all.length, MAX_LIST),
    verified: all.slice(0, MAX_LIST).map(summary),
  };
}

/** get-drift: one drift with its evidence, and the AI hypothesis if there is one. */
export async function getDrift(deps: RovoDeps, payload: Payload, context: Context) {
  const key = str(payload?.driftKey).toUpperCase();
  if (!DRIFT_KEY.test(key)) return { error: 'Drift keys look like DRF-1A2B3.' };
  const s = await viewerSnapshot(deps, context);
  if (!s) return ACCESS_UNAVAILABLE;
  const d = s.drifts.find((x) => x.key === key);
  // Hidden and missing drifts get the same answer.
  return d ? detail(d, s) : { error: `No drift ${key} that you can see.` };
}

/** drifts-for-issue: open drifts that involve a Jira issue (the input, or the issue Rovo is open on). */
export async function driftsForIssue(deps: RovoDeps, payload: Payload, context: Context) {
  const key = (str(payload?.issueKey) || str(payload?.context?.jira?.issueKey)).toUpperCase();
  if (!ISSUE_KEY.test(key)) return { error: 'Give a Jira issue key, such as PAY-214, or ask from an open issue.' };
  const s = await viewerSnapshot(deps, context);
  if (!s) return ACCESS_UNAVAILABLE;
  const hits = s.drifts.filter((d) => ACTIVE.has(d.status) && d.impactedIssueKeys.includes(key)).sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return { labels: LABELS, issue: key, total: hits.length, verified: hits.slice(0, MAX_LIST).map(summary) };
}
