/**
 * Data access boundary.
 *
 * The UI only talks to `SyntraRepository`. Phase 1 ships `SampleRepository`
 * (in-browser, sample data, persisted to localStorage). Phase 2 adds a
 * `ForgeRepository` that calls Forge resolvers via `@forge/bridge` `invoke`,
 * keeping the UI unchanged.
 */
import type { DriftStatus, Settings, Snapshot } from '../domain/types';
import type { ProjectOption } from './contract';

export interface DecideResolutionInput {
  resolutionId: string;
  decision: 'approved' | 'rejected';
  approvedChangeIds: string[];
  note?: string;
}

export interface ScanResult {
  checked: number;
  drifting: number;
  newDrifts: number;
  /**
   * `completed`: the comparator ran (sample mode).
   * `queued`: live mode queued a fresh read of Jira and Confluence. The results arrive later.
   * `in-progress`: a read was already running.
   */
  state?: 'completed' | 'queued' | 'in-progress';
}

export interface SyntraRepository {
  readonly mode: Snapshot['dataMode'];
  load(): Promise<Snapshot>;
  setDriftStatus(driftId: string, status: DriftStatus, note?: string): Promise<Snapshot>;
  decideResolution(input: DecideResolutionInput): Promise<Snapshot>;
  runScan(): Promise<{ snapshot: Snapshot; result: ScanResult }>;
  updateSettings(patch: Partial<Settings>): Promise<Snapshot>;
  /** Jira projects the current user can browse, for the watched-projects picker. */
  listProjects(): Promise<ProjectOption[]>;
  /** Asks Forge LLMs to explain a drift (an AI hypothesis). Live mode only. */
  explainDrift(driftId: string): Promise<Snapshot>;
  /** Retries approved changes that failed to apply. Live mode only. */
  retryResolution(resolutionId: string): Promise<Snapshot>;
  reset(): Promise<Snapshot>;
}
