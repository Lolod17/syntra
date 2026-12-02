/**
 * SYNTRA domain model.
 *
 * These types are shared by the UI and (from Phase 2) the Forge backend
 * resolvers. They intentionally separate two kinds of knowledge:
 *
 *  - `verified`      — deterministic findings derived directly from source
 *                      content (e.g. a set comparison of requirement items vs
 *                      ticket scope). Reproducible, auditable.
 *  - `ai_hypothesis` — interpretation produced by an LLM (explanations, impact
 *                      guesses, recommended fixes). Always shown with a
 *                      confidence score and never auto-applied.
 */

export type Severity = 'critical' | 'warning' | 'info';
export type DriftStatus = 'open' | 'acknowledged' | 'resolving' | 'resolved' | 'dismissed';
export type Provenance = 'verified' | 'ai_hypothesis';
export type SourceKind = 'confluence' | 'jira' | 'decision';
export type DriftCategory = 'scope' | 'acceptance-criteria' | 'decision' | 'documentation' | 'dependency';

export interface Person {
  id: string;
  name: string;
  initials: string;
  role?: string;
}

export interface SourceRef {
  kind: SourceKind;
  /** Jira issue key, Confluence page id, or decision id. */
  key: string;
  title: string;
  /** Jira project key or Confluence space key. */
  container: string;
  version?: string;
  lastUpdated: string;
  updatedBy: string;
  /** Live data: the author's account id; `updatedBy` is resolved per viewer. */
  updatedByAccountId?: string;
  url?: string;
}

export interface Evidence {
  id: string;
  provenance: Provenance;
  source: SourceRef;
  excerpt: string;
  note: string;
}

export interface ScopeSnapshot {
  source: SourceRef;
  /** Human-readable statement as written in the source. */
  statement: string;
  /** Normalised, comparable scope items extracted from the source. */
  items: string[];
}

export interface AiExplanation {
  provenance: 'ai_hypothesis';
  text: string;
  /** 0..1, estimated by the model. A hint, not a measurement. */
  confidence: number;
  generatedAt: string;
  /** Live data: the model that wrote it (e.g. claude-haiku-5-5). */
  model?: string;
  /** Live data: the drift fingerprint it explains. A changed drift drops it. */
  fingerprint?: string;
}

export interface Drift {
  id: string;
  key: string;
  title: string;
  severity: Severity;
  status: DriftStatus;
  category: DriftCategory;
  project: string;
  detectedAt: string;
  updatedAt: string;
  requirement: ScopeSnapshot;
  implementation: ScopeSnapshot;
  /** Rule-based statement of what was compared and found. Verified. */
  finding?: string;
  /** Why the severity is what it is (rule names, in order applied). Verified. */
  severityReasons?: string[];
  /** AI interpretation. Absent until AI analysis runs; never required for a drift to exist. */
  explanation?: AiExplanation;
  evidence: Evidence[];
  impactedIssueKeys: string[];
  relatedPageIds: string[];
  decisionIds: string[];
  resolutionId?: string;
  statusNote?: string;
  /** Requirement this drift was detected for (live detection). */
  requirementId?: string;
  /** Stable summary of the mismatch; a change reopens dismissed drift. */
  fingerprint?: string;
}

export type IssueStatus = 'To Do' | 'In Progress' | 'In Review' | 'Done';

export interface JiraIssue {
  key: string;
  summary: string;
  /** Jira issue type name, e.g. Epic, Story, Task, Bug, Sub-task. */
  type: string;
  /** Normalised from the Jira status category. `statusName` keeps the workflow's own name. */
  status: IssueStatus;
  statusName?: string;
  /** Jira priority name, e.g. Highest, High, Medium, Low. */
  priority: string;
  /** Display name, resolved for the viewer at read time (never stored for live data). */
  assignee: string;
  assigneeAccountId?: string;
  team: string;
  sprint?: string;
  storyPoints?: number;
  dependsOn: string[];
  dueDate?: string;
  updated?: string;
  url?: string;
}

export interface ConfluencePage {
  id: string;
  title: string;
  /** Confluence space key. */
  space: string;
  version: number;
  lastUpdated: string;
  /** Display name, resolved for the viewer at read time (never stored for live data). */
  updatedBy: string;
  updatedByAccountId?: string;
  requirementIds: string[];
  /** Why SYNTRA reads this page: it carries the requirements label or the decision label. */
  kind?: 'requirements' | 'decision';
  /** Jira issue keys referenced in the page body (links and Jira macros). */
  linkedIssueKeys?: string[];
  url?: string;
}

export interface Requirement {
  id: string;
  title: string;
  pageId: string;
  /** `untracked`: no Jira work is linked, so nothing was compared. */
  status: 'aligned' | 'drifting' | 'untracked';
  linkedIssueKeys: string[];
  /** Scope items extracted from the page section (verified, deterministic). */
  items?: string[];
  /** Where the issue links came from: the requirement's own section, or anywhere on the page. */
  linkedVia?: 'section' | 'page' | 'issue';
}

export interface Decision {
  id: string;
  title: string;
  date: string;
  owner: string;
  ownerAccountId?: string;
  pageId: string;
  summary: string;
}

export interface Team {
  id: string;
  name: string;
  lead: string;
}

export interface Project {
  key: string;
  name: string;
  space: string;
}

/**
 * `jira-update` / `doc-update`: sample data only (edits shown as a diff).
 * `jira-comment` / `jira-create` / `doc-comment`: live proposals SYNTRA can
 * apply. They only add content; they never edit or delete what people wrote.
 */
export type ChangeKind = 'jira-update' | 'doc-update' | 'jira-comment' | 'jira-create' | 'doc-comment';

/** What SYNTRA will do when the change is approved (live data). */
export type ChangeOp =
  | { type: 'jira-comment'; issueKey: string; text: string }
  | { type: 'jira-create'; projectKey: string; summary: string; description: string; linkTo?: string }
  | { type: 'confluence-comment'; pageId: string; text: string };

export interface ProposedChange {
  id: string;
  kind: ChangeKind;
  target: SourceRef;
  field: string;
  before: string;
  after: string;
  op?: ChangeOp;
}

/** Outcome of applying one approved change in Jira or Confluence. */
export interface ChangeResult {
  changeId: string;
  state: 'applied' | 'failed';
  at: string;
  message: string;
  url?: string;
  /** Key of the Jira issue SYNTRA created, for `jira-create`. */
  createdKey?: string;
}

export type ResolutionStatus = 'proposed' | 'approved' | 'rejected';

export interface Resolution {
  id: string;
  driftId: string;
  status: ResolutionStatus;
  title: string;
  rationale: string;
  /** `verified`: a rule-based proposal built from the verified drift. `ai_hypothesis`: written by a model. */
  provenance: Provenance;
  /** 0..1, for AI-written proposals only. */
  confidence?: number;
  generatedAt: string;
  changes: ProposedChange[];
  /** Live data: the drift fingerprint this proposal was built for. */
  fingerprint?: string;
  /** Live data: progress of writing the approved changes. */
  applyState?: 'applying' | 'applied' | 'partial' | 'failed';
  results?: ChangeResult[];
  /** Change ids the reviewer chose to include when approving. */
  approvedChangeIds?: string[];
  decidedAt?: string;
  decidedBy?: string;
  decidedByAccountId?: string;
  reviewerNote?: string;
}

export type ActivityType =
  | 'drift.detected'
  | 'drift.acknowledged'
  | 'drift.dismissed'
  | 'drift.reopened'
  | 'drift.resolved'
  | 'drift.explained'
  | 'resolution.proposed'
  | 'resolution.approved'
  | 'resolution.rejected'
  | 'resolution.applied'
  | 'scan.completed'
  | 'sync.completed'
  | 'sync.failed'
  | 'settings.updated';

export interface ActivityEvent {
  id: string;
  at: string;
  type: ActivityType;
  /** `accountId` is set for live Atlassian users; display names are resolved per viewer. */
  actor: { name: string; kind: 'user' | 'syntra'; accountId?: string };
  message: string;
  driftId?: string;
  resolutionId?: string;
}

export interface Settings {
  sensitivity: 'conservative' | 'balanced' | 'aggressive';
  minConfidence: number;
  autoScan: boolean;
  notifyOnCritical: boolean;
  /** Jira project keys SYNTRA reads. */
  watchedProjects: string[];
  /** Confluence label marking requirement pages (PRDs, specs). */
  requirementLabel: string;
  /** Confluence label marking decision-log pages. */
  decisionLabel: string;
  /** Live data: write AI explanations for drifts with Forge LLMs. Findings never depend on it. */
  aiExplanations: boolean;
}

/** Outcome of the last detection run (live mode). */
export interface DetectionStatus {
  ranAt: string;
  requirements: number;
  compared: number;
  drifting: number;
  untracked: number;
}

export type SyncState = 'idle' | 'queued' | 'running' | 'succeeded' | 'failed';

/** Status of reading Jira and Confluence into SYNTRA. Live mode only. */
export interface SyncStatus {
  state: SyncState;
  requestedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  /** User-readable failure or partial-read note. */
  message?: string;
  counts?: { projects: number; issues: number; pages: number; decisions: number };
  /** False when the app is not connected to Confluence on this site. */
  confluenceConnected?: boolean;
  /** Read limits hit during the last sync (content beyond them was not read). */
  truncated?: string[];
}

export interface Snapshot {
  dataMode: 'sample' | 'live';
  /** Display name of the workspace: the sample org, or the Atlassian site host. */
  workspaceName?: string;
  currentUser: Person;
  projects: Project[];
  teams: Team[];
  issues: JiraIssue[];
  pages: ConfluencePage[];
  requirements: Requirement[];
  decisions: Decision[];
  drifts: Drift[];
  resolutions: Resolution[];
  activity: ActivityEvent[];
  settings: Settings;
  /** Daily detection counts for the trend chart, oldest first. */
  trend: { date: string; critical: number; warning: number; info: number }[];
  /** ISO time of the last completed scan; null until the first scan. */
  lastScanAt: string | null;
  /** Live mode: ingestion status. Absent in the sample workspace. */
  sync?: SyncStatus;
  /** Live mode: last detection run. */
  detection?: DetectionStatus;
}
