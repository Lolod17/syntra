/**
 * The resolver contract shared by `ForgeRepository` (the browser) and
 * `src/resolvers` (the Forge backend). Changing a name here breaks both sides
 * at compile time, not at runtime.
 */
import type { DriftStatus, Settings, Snapshot } from '../domain/types';
import type { DecideResolutionInput, ScanResult } from './repository';

export const RESOLVERS = {
  getSnapshot: 'getSnapshot',
  setDriftStatus: 'setDriftStatus',
  decideResolution: 'decideResolution',
  runScan: 'runScan',
  updateSettings: 'updateSettings',
  listProjects: 'listProjects',
  explainDrift: 'explainDrift',
  retryResolution: 'retryResolution',
} as const;

/** A Jira project the viewer can browse (for the watched-projects picker). */
export interface ProjectOption {
  key: string;
  name: string;
}

export interface ResolverPayloads {
  getSnapshot: Record<string, never>;
  setDriftStatus: { driftId: string; status: DriftStatus; note?: string };
  decideResolution: DecideResolutionInput;
  runScan: Record<string, never>;
  updateSettings: { patch: Partial<Settings> };
  listProjects: Record<string, never>;
  explainDrift: { driftId: string };
  retryResolution: { resolutionId: string };
}

export interface ResolverResults {
  getSnapshot: Snapshot;
  setDriftStatus: Snapshot;
  decideResolution: Snapshot;
  runScan: { snapshot: Snapshot; result: ScanResult };
  updateSettings: Snapshot;
  listProjects: ProjectOption[];
  explainDrift: Snapshot;
  retryResolution: Snapshot;
}

/**
 * Resolvers return this envelope so the UI can show a safe, user-readable
 * message. The one exception is Forge's consent error, which is rethrown so
 * Forge can show its own "Allow access" screen.
 */
export type Envelope<T> = { ok: true; data: T } | { ok: false; error: string };
