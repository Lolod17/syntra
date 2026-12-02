/**
 * Pure state transitions shared by the in-browser SampleRepository and the
 * Forge backend (src/service.ts). Keeping them here means the sample
 * workspace and the live app enforce exactly the same rules.
 *
 * No I/O, no clocks, no randomness: callers pass `at`, `id` and `actor`.
 */
import { compareScope, isAligned } from './detect';
import type { ActivityEvent, ActivityType, Drift, DriftStatus, Resolution, Settings } from './types';

export const DRIFT_STATUSES: readonly DriftStatus[] = ['open', 'acknowledged', 'resolving', 'resolved', 'dismissed'];
export const NOTE_MAX = 500;

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

type Actor = ActivityEvent['actor'];
interface Meta {
  at: string;
  eventId: string;
  actor: Actor;
}

const STATUS_EVENT: Record<DriftStatus, ActivityType> = {
  open: 'drift.reopened',
  acknowledged: 'drift.acknowledged',
  resolving: 'drift.acknowledged',
  resolved: 'drift.resolved',
  dismissed: 'drift.dismissed',
};
const STATUS_VERB: Record<DriftStatus, string> = {
  open: 'Reopened',
  acknowledged: 'Acknowledged',
  resolving: 'Started resolving',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

function cleanNote(note: unknown): string | undefined {
  if (note === undefined || note === null) return undefined;
  if (typeof note !== 'string') throw new DomainError('Note must be text.');
  const t = note.trim();
  if (t.length > NOTE_MAX) throw new DomainError(`Note must be ${NOTE_MAX} characters or fewer.`);
  return t || undefined;
}

export function changeDriftStatus(
  drift: Drift,
  status: DriftStatus,
  rawNote: unknown,
  m: Meta,
): { drift: Drift; event: ActivityEvent } {
  if (!DRIFT_STATUSES.includes(status)) throw new DomainError('Unknown drift status.');
  const note = cleanNote(rawNote);
  if (status === 'dismissed' && !note) throw new DomainError('Give a reason for dismissing this drift.');
  const next: Drift = { ...drift, status, statusNote: note, updatedAt: m.at };
  const event: ActivityEvent = {
    id: m.eventId,
    at: m.at,
    actor: m.actor,
    type: STATUS_EVENT[status],
    message: `${STATUS_VERB[status]} ${drift.key}${note ? `: “${note}”` : '.'}`,
    driftId: drift.id,
  };
  return { drift: next, event };
}

export interface ResolutionDecision {
  decision: 'approved' | 'rejected';
  approvedChangeIds: string[];
  note?: string;
}

export function decideResolution(
  res: Resolution,
  drift: Drift,
  input: ResolutionDecision,
  m: Meta & { syncNote: string },
): { resolution: Resolution; drift: Drift; event: ActivityEvent } {
  if (input.decision !== 'approved' && input.decision !== 'rejected') throw new DomainError('Unknown decision.');
  if (res.status !== 'proposed') throw new DomainError('This resolution has already been decided.');
  if (res.driftId !== drift.id) throw new DomainError('Resolution does not belong to this drift.');
  const note = cleanNote(input.note);
  const ids = Array.isArray(input.approvedChangeIds) ? [...new Set(input.approvedChangeIds)] : [];
  const known = new Set(res.changes.map((c) => c.id));
  if (ids.some((id) => typeof id !== 'string' || !known.has(id))) throw new DomainError('Unknown change selected.');

  const approved = input.decision === 'approved';
  if (approved && ids.length === 0) throw new DomainError('Select at least one change to approve.');
  if (!approved && !note) throw new DomainError('Give a reason for rejecting this resolution.');

  const resolution: Resolution = {
    ...res,
    status: input.decision,
    approvedChangeIds: approved ? ids : [],
    decidedAt: m.at,
    decidedBy: m.actor.name,
    decidedByAccountId: m.actor.accountId,
    reviewerNote: note,
  };
  const nextDrift: Drift = approved ? { ...drift, status: 'resolving', updatedAt: m.at } : drift;
  const message = approved
    ? `Approved ${ids.length} of ${res.changes.length} changes for ${drift.key}. ${m.syncNote}`
    : `Rejected the proposed resolution for ${drift.key}: “${note}”`;
  const event: ActivityEvent = {
    id: m.eventId,
    at: m.at,
    actor: m.actor,
    type: approved ? 'resolution.approved' : 'resolution.rejected',
    message,
    driftId: drift.id,
    resolutionId: res.id,
  };
  return { resolution, drift: nextDrift, event };
}

/** Re-runs the deterministic comparator over stored drift records. */
export function scanDrifts(drifts: Drift[], requirementCount: number) {
  const active = drifts.filter((d) => d.status !== 'dismissed');
  const drifting = active.filter((d) => !isAligned(compareScope(d.requirement.items, d.implementation.items))).length;
  return { checked: requirementCount, drifting, newDrifts: 0 };
}

const SENSITIVITY: Settings['sensitivity'][] = ['conservative', 'balanced', 'aggressive'];

/** Validates an untrusted settings patch; returns only known, well-typed fields. */
export const MAX_WATCHED_PROJECTS = 15;

export function sanitiseSettingsPatch(patch: unknown): Partial<Settings> {
  if (!patch || typeof patch !== 'object') throw new DomainError('Invalid settings.');
  const p = patch as Record<string, unknown>;
  const out: Partial<Settings> = {};
  if ('sensitivity' in p) {
    if (!SENSITIVITY.includes(p.sensitivity as Settings['sensitivity'])) throw new DomainError('Invalid sensitivity.');
    out.sensitivity = p.sensitivity as Settings['sensitivity'];
  }
  if ('minConfidence' in p) {
    const v = p.minConfidence;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new DomainError('Confidence must be between 0 and 1.');
    out.minConfidence = v;
  }
  for (const k of ['autoScan', 'notifyOnCritical', 'aiExplanations'] as const) {
    if (k in p) {
      if (typeof p[k] !== 'boolean') throw new DomainError(`${k} must be true or false.`);
      out[k] = p[k] as boolean;
    }
  }
  if ('watchedProjects' in p) {
    const v = p.watchedProjects;
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !/^[A-Z][A-Z0-9_]{0,19}$/.test(x)))
      throw new DomainError('Watched projects must be Jira project keys.');
    // 15 × 300 issues stays within one storage read budget (see kvsStore).
    if (new Set(v).size > MAX_WATCHED_PROJECTS) throw new DomainError(`Watch at most ${MAX_WATCHED_PROJECTS} Jira projects.`);
    out.watchedProjects = [...new Set(v as string[])];
  }
  for (const k of ['requirementLabel', 'decisionLabel'] as const) {
    if (k in p) {
      const v = p[k];
      // Confluence labels are lowercase and cannot contain spaces.
      if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(v)) throw new DomainError('Labels use lowercase letters, numbers, dots, dashes or underscores.');
      out[k] = v;
    }
  }
  if (out.requirementLabel && out.decisionLabel && out.requirementLabel === out.decisionLabel) throw new DomainError('Requirement and decision labels must differ.');
  if (Object.keys(out).length === 0) throw new DomainError('No settings to update.');
  return out;
}

/** Daily detection counts for the last `days` days, oldest first. */
export function trendFromDrifts(drifts: Drift[], today: Date, days = 30) {
  const out: { date: string; critical: number; warning: number; info: number }[] = [];
  const index = new Map<string, (typeof out)[number]>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const row = { date: d.toISOString().slice(0, 10), critical: 0, warning: 0, info: 0 };
    out.push(row);
    index.set(row.date, row);
  }
  for (const drift of drifts) {
    const row = index.get(drift.detectedAt.slice(0, 10));
    if (row) row[drift.severity]++;
  }
  return out;
}
