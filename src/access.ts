/**
 * Permission-aware reads. Ingestion stores what the app can see. Before
 * anything reaches a browser, the snapshot is filtered to the Jira projects
 * and Confluence spaces the viewer can see, checked as that viewer
 * (`asUser`). Display names are looked up at the same time and never stored.
 */
import { RequestProductNotAllowedError } from '@forge/api';
import type { Snapshot, SourceRef } from '../static/dashboard/src/domain/types';
import { isStatus, type ProductClient } from './ingest/client';
import { readVisibleSpaceKeys } from './ingest/confluence';
import { readDisplayNames, readProjects } from './ingest/jira';

export interface ViewerAccess {
  /** Of `keys`, the Jira project keys the viewer can browse. */
  visibleProjects(keys: string[]): Promise<Set<string>>;
  /** Of `keys`, the Confluence space keys the viewer can view. Empty if Confluence is not connected. */
  visibleSpaces(keys: string[]): Promise<Set<string>>;
  displayNames(accountIds: string[]): Promise<Map<string, string>>;
}

export function productAccess(asUser: ProductClient): ViewerAccess {
  return {
    async visibleProjects(keys) {
      if (keys.length === 0) return new Set();
      return new Set((await readProjects(asUser, keys)).map((p) => p.key));
    },
    async visibleSpaces(keys) {
      if (keys.length === 0) return new Set();
      try {
        return await readVisibleSpaceKeys(asUser, keys);
      } catch (e) {
        console.warn(`syntra access: Confluence space check failed (${(e as Error)?.name}: ${(e as Error)?.message})`);
        if (e instanceof RequestProductNotAllowedError || isStatus(e, 401, 403, 404)) return new Set();
        throw e;
      }
    },
    async displayNames(ids) {
      return ids.length ? readDisplayNames(asUser, ids) : new Map();
    },
  };
}

export const UNKNOWN_PERSON = 'Atlassian user';
const projectOfIssue = (key: string) => key.split('-')[0];

/**
 * Removes everything the viewer may not see and fills in display names.
 * Records whose source is not visible are dropped, never masked: a hidden
 * drift does not reveal that it exists.
 */
export async function applyViewerAccess(s: Snapshot, viewerAccountId: string, access: ViewerAccess): Promise<Snapshot> {
  const projectKeys = [...new Set([...s.projects.map((p) => p.key), ...s.issues.map((i) => projectOfIssue(i.key)), ...s.drifts.map((d) => d.project)])];
  const refs = s.drifts.flatMap((d) => [d.requirement.source, d.implementation.source, ...d.evidence.map((e) => e.source)]);
  const spaceKeys = [...new Set([...s.pages.map((p) => p.space), ...refs.filter((r) => r.kind === 'confluence').map((r) => r.container)].filter(Boolean))];
  for (const r of refs) if (r.kind === 'jira' && r.container) projectKeys.push(r.container);
  const [projects, spaces] = await Promise.all([access.visibleProjects(projectKeys), access.visibleSpaces(spaceKeys)]);

  const issues = s.issues.filter((i) => projects.has(projectOfIssue(i.key)));
  const pages = s.pages.filter((p) => spaces.has(p.space));
  const pageIds = new Set(pages.map((p) => p.id));
  const decisions = s.decisions.filter((d) => pageIds.has(d.pageId));
  const requirements = s.requirements.filter((r) => pageIds.has(r.pageId));
  const canSee = (r: SourceRef) => (r.kind === 'jira' ? projects.has(r.container) : r.kind === 'confluence' ? spaces.has(r.container) : true);
  // A drift is shown only when the viewer can see both its project and the requirement page.
  const drifts = s.drifts
    .filter((d) => projects.has(d.project) && canSee(d.requirement.source))
    .map((d) => ({ ...d, evidence: d.evidence.filter((e) => canSee(e.source)) }));
  const driftIds = new Set(drifts.map((d) => d.id));
  const resolutions = s.resolutions.filter((r) => driftIds.has(r.driftId));
  const activity = s.activity.filter((e) => !e.driftId || driftIds.has(e.driftId));
  const teamNames = new Set(issues.map((i) => i.team));

  const ids = [
    viewerAccountId,
    ...issues.map((i) => i.assigneeAccountId),
    ...pages.map((p) => p.updatedByAccountId),
    ...decisions.map((d) => d.ownerAccountId),
    ...activity.map((e) => e.actor.accountId),
    ...resolutions.map((r) => r.decidedByAccountId),
    ...drifts.flatMap((d) => [d.requirement.source, d.implementation.source, ...d.evidence.map((e) => e.source)].map((r) => r.updatedByAccountId)),
  ].filter((x): x is string => !!x);
  const names = await access.displayNames(ids).catch(() => new Map<string, string>());
  const nameOf = (id?: string, fallback = UNKNOWN_PERSON) => (id ? names.get(id) ?? fallback : fallback);
  const actorName = (id?: string, fallback = UNKNOWN_PERSON) => (id === viewerAccountId ? 'You' : nameOf(id, fallback));

  const me = names.get(viewerAccountId);
  return {
    ...s,
    currentUser: { ...s.currentUser, name: me ?? 'You', initials: initials(me) },
    projects: s.projects.filter((p) => projects.has(p.key)),
    teams: s.teams.filter((t) => teamNames.has(t.name)),
    issues: issues.map((i) => ({ ...i, assignee: i.assigneeAccountId ? nameOf(i.assigneeAccountId) : 'Unassigned' })),
    pages: pages.map((p) => ({ ...p, updatedBy: nameOf(p.updatedByAccountId) })),
    decisions: decisions.map((d) => ({ ...d, owner: nameOf(d.ownerAccountId) })),
    requirements,
    drifts: drifts.map((d) => {
      const named = (r: SourceRef): SourceRef => (r.updatedByAccountId ? { ...r, updatedBy: nameOf(r.updatedByAccountId) } : r);
      return {
        ...d,
        requirement: { ...d.requirement, source: named(d.requirement.source) },
        implementation: { ...d.implementation, source: named(d.implementation.source) },
        evidence: d.evidence.map((e) => ({ ...e, source: named(e.source) })),
      };
    }),
    resolutions: resolutions.map((r) => (r.decidedByAccountId ? { ...r, decidedBy: actorName(r.decidedByAccountId) } : r)),
    activity: activity.map((e) => (e.actor.kind === 'user' ? { ...e, actor: { ...e.actor, name: actorName(e.actor.accountId, e.actor.name) } } : e)),
  };
}

function initials(name?: string) {
  if (!name) return 'ME';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || 'ME';
}
