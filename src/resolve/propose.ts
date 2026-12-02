/**
 * SYNTRA Resolve: proposals. Rule-based and deterministic, built only from
 * the verified drift. Each proposal offers changes that ADD content (a Jira
 * issue for the missing scope, a comment on the work, a comment on the
 * requirement page). The reviewer picks which ones to apply. Nothing edits
 * or deletes what people wrote.
 *
 * Lifecycle (one open proposal per drift and fingerprint):
 *   active drift, no proposal for its fingerprint → propose
 *   proposal still `proposed`, drift changed or closed → withdraw (delete)
 *   approved or rejected for this fingerprint → don't propose again
 */
import type { ActivityEvent, Drift, JiraIssue, ProposedChange, Resolution } from '../../static/dashboard/src/domain/types';
import { contentHash } from '../ingest/text';

const OPEN = new Set(['open', 'acknowledged']);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export const resolutionIdFor = (d: Drift) => `res-${d.id.slice(2)}-${contentHash(d.fingerprint ?? '')}`;
export const missingItems = (d: Drift) => d.requirement.items.filter((i) => !d.implementation.items.includes(i));

export function proposeResolution(d: Drift, now: string, issues: Map<string, JiraIssue>): Resolution {
  const missing = missingItems(d);
  const page = d.requirement.source;
  const primary = d.impactedIssueKeys[0];
  const issue = issues.get(primary);
  const project = primary.split('-')[0];
  const reqTitle = d.requirement.statement.split('\n')[0] || page.title;
  const where = `“${reqTitle}” in ${page.title}${page.version ? ` (${page.version})` : ''}`;
  const pageLink = page.url ? `\nRequirement: ${page.url}` : '';

  const summary = `Add ${list(missing)} (required by ${page.title})`.slice(0, 250);
  const description =
    `${where} lists ${list(d.requirement.items)}. The linked work (${list(d.impactedIssueKeys)}) covers ${d.implementation.items.length ? list(d.implementation.items) : 'none of them'}.` +
    `\n\nThis issue tracks the missing scope: ${list(missing)}.${pageLink}\n\nCreated by SYNTRA from drift ${d.key} after approval.`;
  const comment =
    `SYNTRA found scope drift ${d.key}: ${where} also requires ${list(missing)}, which this issue does not mention.` +
    ` Please confirm whether it is in scope for this work.${pageLink}`;
  const pageComment =
    `SYNTRA found scope drift ${d.key}: this section lists ${list(missing)}, but the linked Jira work (${list(d.impactedIssueKeys)}${issue ? `, ${issue.statusName ?? issue.status}` : ''}) does not include it.` +
    ` Please confirm whether ${list(missing)} is still in scope. If it is deferred, update this section so the requirement matches the plan.`;

  const changes: ProposedChange[] = [
    {
      id: 'create',
      kind: 'jira-create',
      target: { kind: 'jira', key: project, title: `New issue in ${project}`, container: project, lastUpdated: now, updatedBy: '' },
      field: 'New issue',
      before: '',
      after: `${summary}\n\n${description}`,
      op: { type: 'jira-create', projectKey: project, summary, description, linkTo: primary },
    },
    {
      id: 'comment-issue',
      kind: 'jira-comment',
      target: d.implementation.source,
      field: 'Comment',
      before: '',
      after: comment,
      op: { type: 'jira-comment', issueKey: primary, text: comment },
    },
  ];
  if (page.kind === 'confluence') {
    changes.push({
      id: 'comment-page',
      kind: 'doc-comment',
      target: page,
      field: 'Page comment',
      before: '',
      after: pageComment,
      op: { type: 'confluence-comment', pageId: page.key, text: pageComment },
    });
  }

  return {
    id: resolutionIdFor(d),
    driftId: d.id,
    status: 'proposed',
    title: `Track ${list(missing)} in Jira, or confirm the requirement`,
    rationale:
      `${list(missing)} ${missing.length === 1 ? 'is' : 'are'} required by ${where} but missing from ${list(d.impactedIssueKeys)}. ` +
      `Pick the changes that match what the team intends: create a Jira issue for the missing scope and flag it on ${primary}, ` +
      `and/or ask the page owner to confirm the requirement. SYNTRA applies only what you approve, with your permissions.`,
    provenance: 'verified',
    generatedAt: now,
    changes,
    fingerprint: d.fingerprint,
  };
}

export interface ResolutionPlan {
  upserts: Resolution[];
  deletes: string[];
  drifts: Drift[];
  events: ActivityEvent[];
}

/** Brings proposals in line with the drifts after a detection run. */
export function planResolutions(drifts: Drift[], existing: Resolution[], issues: JiraIssue[], now: string, newId: () => string): ResolutionPlan {
  const issueMap = new Map(issues.map((i) => [i.key, i]));
  const byDrift = new Map<string, Resolution[]>();
  for (const r of existing) byDrift.set(r.driftId, [...(byDrift.get(r.driftId) ?? []), r]);
  const plan: ResolutionPlan = { upserts: [], deletes: [], drifts: [], events: [] };

  for (const d of drifts) {
    const mine = byDrift.get(d.id) ?? [];
    let resolutionId = d.resolutionId;
    // Withdraw undecided proposals that no longer match the drift.
    for (const r of mine) {
      if (r.status === 'proposed' && (!OPEN.has(d.status) || r.fingerprint !== d.fingerprint)) {
        plan.deletes.push(r.id);
        if (resolutionId === r.id) resolutionId = undefined;
      }
    }
    // Refresh the text of an undecided proposal for the same drift when it
    // would now be written differently (a corrected link, a new page title).
    // The id is kept, so nothing the reviewer has open changes identity.
    for (const r of mine) {
      if (r.status !== 'proposed' || r.applyState || r.fingerprint !== d.fingerprint || plan.deletes.includes(r.id) || !OPEN.has(d.status)) continue;
      if (!d.impactedIssueKeys.length || !missingItems(d).length) continue;
      const fresh = proposeResolution(d, r.generatedAt, issueMap);
      const shape = (x: Resolution) => JSON.stringify([x.title, x.rationale, x.changes.map((c) => [c.id, c.after, c.op])]);
      if (shape(fresh) !== shape(r)) plan.upserts.push({ ...r, title: fresh.title, rationale: fresh.rationale, changes: fresh.changes });
    }
    const decidedOrOpen = mine.some((r) => r.fingerprint === d.fingerprint && !plan.deletes.includes(r.id));
    if (OPEN.has(d.status) && d.fingerprint && d.impactedIssueKeys.length && missingItems(d).length && !decidedOrOpen) {
      const res = proposeResolution(d, now, issueMap);
      plan.upserts.push(res);
      resolutionId = res.id;
      plan.events.push({ id: newId(), at: now, type: 'resolution.proposed', actor: { name: 'SYNTRA', kind: 'syntra' }, message: `proposed a fix for ${d.key}: ${res.title}.`, driftId: d.id, resolutionId: res.id });
    }
    if (resolutionId !== d.resolutionId) plan.drifts.push({ ...d, resolutionId });
  }
  return plan;
}
