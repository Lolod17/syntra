/**
 * Forge KVS key schema (v1).
 *
 * Keys must match /^[a-zA-Z0-9:._\s#-]+$/ and be at most 500 characters,
 * and values must stay under 240 KiB. Each record has its own key so updates
 * stay small and two reviewers rarely write the same key.
 *
 *   meta                       { schemaVersion, lastScanAt }
 *   settings                   Settings
 *   drift:{id}                 Drift
 *   resolution:{id}            Resolution
 *   activity:{at}:{id}         ActivityEvent   (pruned to ACTIVITY_LIMIT)
 *   project:{key}              Project         ┐
 *   team:{id}                  Team            │ written by ingestion
 *   issue:{key}                JiraIssue       │ (Phase 3); empty until
 *   page:{id}                  ConfluencePage  │ then
 *   requirement:{id}           Requirement     │
 *   decision:{id}              Decision        ┘
 *   content:issue:{key}        IssueContent    text for the detection engine,
 *   content:page:{id}          PageContent     kept apart so snapshots stay small
 *   claim:decision:{resId}     { by, at }      created once (FAIL_IF_EXISTS): one decision per resolution
 *   claim:apply:{resId}        { by, at }      TTL lock while approved changes are written
 *
 * Personal data: only Atlassian account ids are stored. Display names are
 * resolved for each viewer at read time and never persisted.
 */
import type { DetectionStatus, SyncStatus } from '../../static/dashboard/src/domain/types';

export const SCHEMA_VERSION = 1;
export const ACTIVITY_LIMIT = 300;

const ID = /^[A-Za-z0-9._-]{1,120}$/;

/** Ids come from the browser, so validate them before building a key. */
export function assertId(id: unknown, what = 'id'): string {
  if (typeof id !== 'string' || !ID.test(id)) throw new KeyError(`Invalid ${what}.`);
  return id;
}

export class KeyError extends Error {}

export const keys = {
  meta: 'meta',
  settings: 'settings',
  drift: (id: string) => `drift:${assertId(id, 'drift id')}`,
  resolution: (id: string) => `resolution:${assertId(id, 'resolution id')}`,
  activity: (at: string, id: string) => `activity:${at}:${assertId(id, 'event id')}`,
  project: (key: string) => `project:${assertId(key, 'project key')}`,
  team: (id: string) => `team:${assertId(id, 'team id')}`,
  issue: (key: string) => `issue:${assertId(key, 'issue key')}`,
  page: (id: string) => `page:${assertId(id, 'page id')}`,
  decision: (id: string) => `decision:${assertId(id, 'decision id')}`,
  issueContent: (key: string) => `content:issue:${assertId(key, 'issue key')}`,
  pageContent: (id: string) => `content:page:${assertId(id, 'page id')}`,
  requirement: (id: string) => `requirement:${assertId(id, 'requirement id')}`,
  /** Written once with FAIL_IF_EXISTS: whoever creates it decides the resolution. */
  decisionClaim: (id: string) => `claim:decision:${assertId(id, 'resolution id')}`,
  /** Short-lived (TTL) lock while approved changes are written. */
  applyLock: (id: string) => `claim:apply:${assertId(id, 'resolution id')}`,
  prefix: {
    drift: 'drift:',
    resolution: 'resolution:',
    activity: 'activity:',
    project: 'project:',
    team: 'team:',
    issue: 'issue:',
    page: 'page:',
    requirement: 'requirement:',
    decision: 'decision:',
    issueContent: 'content:issue:',
    pageContent: 'content:page:',
  },
} as const;

export interface Meta {
  schemaVersion: number;
  lastScanAt: string | null;
  sync?: SyncStatus;
  /** Site origin (https://x.atlassian.net), learned from Jira API responses. */
  siteOrigin?: string;
  detection?: DetectionStatus;
  /** Set when an event-driven detection run is queued; cleared when it runs. */
  detectionQueuedAt?: string;
  /** Forge LLM calls made today (UTC), for the daily cap. */
  ai?: { day: string; calls: number };
  /** Last personal data report (privacy.reportPersonalData). */
  privacyReportedAt?: string;
}
