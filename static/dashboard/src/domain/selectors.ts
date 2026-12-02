/**
 * Pure derivations over a Snapshot. Everything here is deterministic
 * (i.e. "verified" relative to the source data) — no AI involved.
 */
import { compareScope, type ScopeComparison } from './detect';
import type { Drift, DriftStatus, JiraIssue, Severity, Snapshot } from './types';

export const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
export const ACTIVE_STATUSES: DriftStatus[] = ['open', 'acknowledged', 'resolving'];
export const isActive = (d: Drift) => ACTIVE_STATUSES.includes(d.status);

export function comparisonFor(d: Drift): ScopeComparison {
  return compareScope(d.requirement.items, d.implementation.items);
}

export function overviewStats(s: Snapshot) {
  const active = s.drifts.filter(isActive);
  const aligned = s.requirements.filter((r) => r.status === 'aligned').length;
  // Untracked requirements (no linked Jira work) were not compared, so they count neither way.
  const untracked = s.requirements.filter((r) => r.status === 'untracked').length;
  const tracked = s.requirements.length - untracked;
  return {
    total: active.length,
    critical: active.filter((d) => d.severity === 'critical').length,
    warning: active.filter((d) => d.severity === 'warning').length,
    info: active.filter((d) => d.severity === 'info').length,
    aligned,
    requirements: s.requirements.length,
    tracked,
    untracked,
    alignment: tracked ? aligned / tracked : 1,
    pendingApprovals: s.resolutions.filter((r) => r.status === 'proposed').length,
  };
}

export type HealthBand = 'healthy' | 'at-risk' | 'critical';

export function projectHealth(s: Snapshot) {
  return s.projects.map((p) => {
    const pageIds = new Set(s.pages.filter((pg) => pg.space === p.space).map((pg) => pg.id));
    const reqs = s.requirements.filter((r) => pageIds.has(r.pageId) && r.status !== 'untracked');
    const aligned = reqs.filter((r) => r.status === 'aligned').length;
    const active = s.drifts.filter((d) => d.project === p.key && isActive(d));
    const crit = active.filter((d) => d.severity === 'critical').length;
    const warn = active.filter((d) => d.severity === 'warning').length;
    const base = reqs.length ? (aligned / reqs.length) * 100 : 100;
    const score = Math.max(0, Math.min(100, Math.round(base + 25 - crit * 12 - warn * 5)));
    const band: HealthBand = score >= 80 ? 'healthy' : score >= 60 ? 'at-risk' : 'critical';
    return { project: p, score, band, aligned, total: reqs.length, critical: crit, warning: warn };
  });
}

export const issueByKey = (s: Snapshot, key: string) => s.issues.find((i) => i.key === key);

/* ------------------------------------------------------------------ */
/* SYNTRA IMPACT                                                       */
/* ------------------------------------------------------------------ */

export interface ImpactedIssue {
  issue: JiraIssue;
  relation: 'direct' | 'dependent';
  via?: string;
}

export interface RiskFactor {
  label: string;
  detail: string;
  points: number;
}

export interface ImpactReport {
  issues: ImpactedIssue[];
  teams: { name: string; lead: string; issues: string[]; points: number }[];
  requirements: Snapshot['requirements'];
  pages: Snapshot['pages'];
  decisions: Snapshot['decisions'];
  risk: { score: number; level: 'low' | 'medium' | 'high'; factors: RiskFactor[] };
}

export function impactFor(s: Snapshot, drift: Drift): ImpactReport {
  const direct = new Set(drift.impactedIssueKeys);
  const result: ImpactedIssue[] = [];
  for (const key of drift.impactedIssueKeys) {
    const issue = issueByKey(s, key);
    if (issue) result.push({ issue, relation: 'direct' });
  }
  // One hop of transitive dependents not already listed.
  for (const issue of s.issues) {
    if (direct.has(issue.key)) continue;
    const via = issue.dependsOn.find((k) => direct.has(k));
    if (via) result.push({ issue, relation: 'dependent', via });
  }

  const teamMap = new Map<string, { name: string; lead: string; issues: string[]; points: number }>();
  for (const { issue } of result) {
    const team = s.teams.find((t) => t.name === issue.team);
    const entry = teamMap.get(issue.team) ?? { name: issue.team, lead: team?.lead ?? '—', issues: [], points: 0 };
    entry.issues.push(issue.key);
    entry.points += issue.storyPoints ?? 0;
    teamMap.set(issue.team, entry);
  }

  const pageIds = new Set(drift.relatedPageIds);
  const requirements = s.requirements.filter((r) => pageIds.has(r.pageId) && r.linkedIssueKeys.some((k) => direct.has(k)));
  const pages = s.pages.filter((p) => pageIds.has(p.id));
  const decisions = s.decisions.filter((d) => drift.decisionIds.includes(d.id));

  const factors: RiskFactor[] = [];
  const sevPts = { critical: 35, warning: 18, info: 6 }[drift.severity];
  factors.push({ label: 'Severity', detail: `${drift.severity} drift`, points: sevPts });
  const shipping = result.filter((r) => r.issue.status === 'In Progress' || r.issue.status === 'In Review').length;
  if (shipping) factors.push({ label: 'Work in flight', detail: `${shipping} issue${shipping > 1 ? 's' : ''} in progress or review`, points: Math.min(20, shipping * 6) });
  const done = result.filter((r) => r.issue.status === 'Done').length;
  if (done) factors.push({ label: 'Already shipped', detail: `${done} issue${done > 1 ? 's' : ''} marked Done`, points: Math.min(15, done * 8) });
  if (teamMap.size > 1) factors.push({ label: 'Cross-team', detail: `${teamMap.size} teams affected`, points: Math.min(15, (teamMap.size - 1) * 5) });
  if (decisions.length) factors.push({ label: 'Contradicts a decision', detail: decisions.map((d) => d.id).join(', '), points: 12 });
  const points = result.reduce((n, r) => n + (r.issue.storyPoints ?? 0), 0);
  if (points) factors.push({ label: 'Effort exposed', detail: `${points} story points`, points: Math.min(10, Math.round(points / 4)) });

  const score = Math.min(100, factors.reduce((n, f) => n + f.points, 0));
  const level = score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low';
  return { issues: result, teams: [...teamMap.values()].sort((a, b) => b.issues.length - a.issues.length), requirements, pages, decisions, risk: { score, level, factors } };
}

/* ------------------------------------------------------------------ */
/* SYNTRA CONTEXT — graph                                              */
/* ------------------------------------------------------------------ */

export type GraphNodeKind = 'decision' | 'page' | 'requirement' | 'issue';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  sub: string;
  project: string;
  drifting: boolean;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: 'records' | 'defines' | 'implements' | 'depends';
  drifting: boolean;
}

export function buildGraph(s: Snapshot, project?: string) {
  const spaceToProject = new Map(s.projects.map((p) => [p.space, p.key]));
  const pageProject = (id: string) => spaceToProject.get(s.pages.find((p) => p.id === id)?.space ?? '') ?? '';
  const activeDrifts = s.drifts.filter(isActive);
  const driftIssues = new Set(activeDrifts.map((d) => d.implementation.source.key));
  const driftPages = new Set(activeDrifts.map((d) => d.requirement.source.key));

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const keep = (p: string) => !project || p === project;

  for (const d of s.decisions) {
    const p = pageProject(d.pageId);
    if (keep(p)) nodes.push({ id: d.id, kind: 'decision', label: d.title, sub: d.id, project: p, drifting: activeDrifts.some((x) => x.decisionIds.includes(d.id)) });
  }
  for (const pg of s.pages) {
    const p = pageProject(pg.id);
    if (keep(p)) nodes.push({ id: `page:${pg.id}`, kind: 'page', label: pg.title, sub: `${pg.space} · v${pg.version}`, project: p, drifting: driftPages.has(pg.id) });
  }
  for (const r of s.requirements) {
    const p = pageProject(r.pageId);
    if (keep(p)) nodes.push({ id: r.id, kind: 'requirement', label: r.title, sub: r.id, project: p, drifting: r.status === 'drifting' });
  }
  const issueKeys = new Set<string>();
  for (const i of s.issues) {
    const p = i.key.split('-')[0];
    if (keep(p) || (project && s.issues.some((x) => x.key.startsWith(project) && x.dependsOn.includes(i.key)))) {
      nodes.push({ id: i.key, kind: 'issue', label: i.summary, sub: `${i.key} · ${i.status}`, project: p, drifting: driftIssues.has(i.key) });
      issueKeys.add(i.key);
    }
  }
  const ids = new Set(nodes.map((n) => n.id));
  const add = (e: GraphEdge) => ids.has(e.from) && ids.has(e.to) && edges.push(e);

  for (const d of s.decisions) add({ from: d.id, to: `page:${d.pageId}`, kind: 'records', drifting: false });
  for (const r of s.requirements) {
    add({ from: `page:${r.pageId}`, to: r.id, kind: 'defines', drifting: r.status === 'drifting' });
    for (const k of r.linkedIssueKeys) add({ from: r.id, to: k, kind: 'implements', drifting: r.status === 'drifting' && driftIssues.has(k) });
  }
  for (const i of s.issues) for (const dep of i.dependsOn) if (issueKeys.has(i.key)) add({ from: dep, to: i.key, kind: 'depends', drifting: false });
  return { nodes, edges };
}

export type SourceCoverage = 'none' | 'unextracted' | 'ready';

/**
 * none:        nothing read from Jira or Confluence yet
 * unextracted: issues/pages are read, but no requirements were extracted, so nothing can be compared
 * ready:       requirements exist, so alignment claims are meaningful
 */
export function sourceCoverage(s: Snapshot): SourceCoverage {
  if (s.requirements.length > 0) return 'ready';
  return s.issues.length > 0 || s.pages.length > 0 ? 'unextracted' : 'none';
}

/** True only when there is something to compare. Never claim "aligned" otherwise. */
export function hasSources(s: Snapshot): boolean {
  return sourceCoverage(s) === 'ready';
}
