/**
 * Personal data reporting (Forge `privacy.reportPersonalData`).
 *
 * SYNTRA stores Atlassian account ids only, never names or emails. Once a day
 * it reports every stored id with the last time it was seen. For accounts that
 * Atlassian reports as closed, it removes the id from every record. The
 * records themselves stay, attributed to "Atlassian user", so the audit trail
 * keeps its shape without pointing to the person.
 */
import type { ActivityEvent, ConfluencePage, Decision, Drift, JiraIssue, Resolution, SourceRef } from '../static/dashboard/src/domain/types';
import { keys } from './storage/keys';
import { writeAll, type Store, type Write } from './storage/store';

export interface AccountReport {
  accountId: string;
  updatedAt: string;
}
export type ReportFn = (accounts: AccountReport[]) => Promise<{ accountId: string; status: 'updated' | 'closed' }[]>;

/** Report at most once a day. */
export const PRIVACY_INTERVAL_MS = 24 * 60 * 60 * 1000;

type Claim = { by?: string; at?: string };

async function loadAll(store: Store) {
  const p = keys.prefix;
  const [issues, pages, decisions, activity, resolutions, drifts, claims] = await Promise.all([
    store.list<JiraIssue>(p.issue),
    store.list<ConfluencePage>(p.page),
    store.list<Decision>(p.decision),
    store.list<ActivityEvent>(p.activity),
    store.list<Resolution>(p.resolution),
    store.list<Drift>(p.drift),
    store.listEntries<Claim>('claim:'),
  ]);
  return { issues, pages, decisions, activity, resolutions, drifts, claims };
}

const refsOf = (d: Drift): SourceRef[] => [d.requirement.source, d.implementation.source, ...d.evidence.map((e) => e.source)];

/** Every stored account id with the latest time SYNTRA saw it. */
export function collectAccounts(all: Awaited<ReturnType<typeof loadAll>>): AccountReport[] {
  const seen = new Map<string, string>();
  const add = (id: string | undefined, at: string | undefined) => {
    if (!id || !/^[A-Za-z0-9:_-]{1,128}$/.test(id)) return;
    const ts = at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : new Date(0).toISOString();
    if (!seen.has(id) || seen.get(id)! < ts) seen.set(id, ts);
  };
  for (const i of all.issues) add(i.assigneeAccountId, i.updated);
  for (const p of all.pages) add(p.updatedByAccountId, p.lastUpdated);
  for (const d of all.decisions) add(d.ownerAccountId, d.date);
  for (const e of all.activity) add(e.actor.accountId, e.at);
  for (const r of all.resolutions) {
    add(r.decidedByAccountId, r.decidedAt);
    for (const c of r.changes) add(c.target.updatedByAccountId, c.target.lastUpdated);
  }
  for (const d of all.drifts) for (const r of refsOf(d)) add(r.updatedByAccountId, r.lastUpdated);
  for (const c of all.claims) add(c.value.by, c.value.at);
  return [...seen].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
}

/** Reports stored accounts and erases the ids of closed ones. Returns how many were erased. */
export async function reportAndPurge(store: Store, report: ReportFn): Promise<{ reported: number; closed: number }> {
  const all = await loadAll(store);
  const accounts = collectAccounts(all);
  if (!accounts.length) return { reported: 0, closed: 0 };
  const closed = new Set((await report(accounts)).filter((u) => u.status === 'closed').map((u) => u.accountId));
  if (!closed.size) return { reported: accounts.length, closed: 0 };

  const gone = (id?: string) => !!id && closed.has(id);
  const scrubRef = (r: SourceRef): SourceRef => (gone(r.updatedByAccountId) ? { ...r, updatedByAccountId: undefined, updatedBy: '' } : r);
  const writes: Write[] = [];
  for (const i of all.issues) if (gone(i.assigneeAccountId)) writes.push({ key: keys.issue(i.key), value: { ...i, assigneeAccountId: undefined } });
  for (const p of all.pages) if (gone(p.updatedByAccountId)) writes.push({ key: keys.page(p.id), value: { ...p, updatedByAccountId: undefined } });
  for (const d of all.decisions) if (gone(d.ownerAccountId)) writes.push({ key: keys.decision(d.id), value: { ...d, ownerAccountId: undefined, owner: '' } });
  for (const e of all.activity) if (gone(e.actor.accountId)) writes.push({ key: keys.activity(e.at, e.id), value: { ...e, actor: { ...e.actor, accountId: undefined, name: 'Atlassian user' } } });
  for (const r of all.resolutions) {
    if (!gone(r.decidedByAccountId) && !r.changes.some((c) => gone(c.target.updatedByAccountId))) continue;
    const decider = gone(r.decidedByAccountId) ? { decidedByAccountId: undefined, decidedBy: 'Atlassian user' } : {};
    writes.push({ key: keys.resolution(r.id), value: { ...r, ...decider, changes: r.changes.map((c) => ({ ...c, target: scrubRef(c.target) })) } });
  }
  for (const d of all.drifts) {
    if (!refsOf(d).some((r) => gone(r.updatedByAccountId))) continue;
    writes.push({
      key: keys.drift(d.id),
      value: {
        ...d,
        requirement: { ...d.requirement, source: scrubRef(d.requirement.source) },
        implementation: { ...d.implementation, source: scrubRef(d.implementation.source) },
        evidence: d.evidence.map((e) => ({ ...e, source: scrubRef(e.source) })),
      },
    });
  }
  for (const c of all.claims) if (gone(c.value.by)) writes.push({ key: c.key, value: { ...c.value, by: undefined } });
  await writeAll(store, writes);
  return { reported: accounts.length, closed: closed.size };
}
