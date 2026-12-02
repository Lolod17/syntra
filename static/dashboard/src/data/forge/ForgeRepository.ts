import { invoke, view } from '@forge/bridge';
import type { DriftStatus, Settings, Snapshot } from '../../domain/types';
import { RESOLVERS, type Envelope, type ProjectOption, type ResolverPayloads, type ResolverResults } from '../contract';
import type { DecideResolutionInput, ScanResult, SyntraRepository } from '../repository';

/**
 * Live repository. Runs only inside an Atlassian product, where it calls the
 * Forge resolvers in `src/resolvers` through the Custom UI bridge. Every
 * response is data from this site's Forge storage. Nothing is invented on
 * the client.
 */
export class ForgeRepository implements SyntraRepository {
  readonly mode = 'live' as const;

  private async call<K extends keyof typeof RESOLVERS>(key: K, payload: ResolverPayloads[K]): Promise<ResolverResults[K]> {
    let res: Envelope<ResolverResults[K]> | void;
    try {
      res = (await invoke(RESOLVERS[key], payload as Record<string, unknown>)) as Envelope<ResolverResults[K]> | void;
    } catch {
      throw new Error('Could not reach the SYNTRA service. Check your connection and try again.');
    }
    if (!res || typeof res !== 'object' || !('ok' in res)) throw new Error('The SYNTRA service returned an unexpected response.');
    if (!res.ok) throw new Error(res.error);
    return res.data;
  }

  private site?: Promise<string | undefined>;

  /** Site host from the bridge context. It needs no extra scope. */
  private siteName() {
    this.site ??= view.getContext().then(
      (c) => { try { return new URL(c.siteUrl).host; } catch { return undefined; } },
      () => undefined,
    );
    return this.site;
  }

  private async withSite(p: Promise<Snapshot>): Promise<Snapshot> {
    const [snapshot, workspaceName] = await Promise.all([p, this.siteName()]);
    return workspaceName ? { ...snapshot, workspaceName } : snapshot;
  }

  load(): Promise<Snapshot> {
    return this.withSite(this.call('getSnapshot', {}));
  }

  setDriftStatus(driftId: string, status: DriftStatus, note?: string): Promise<Snapshot> {
    return this.withSite(this.call('setDriftStatus', { driftId, status, note }));
  }

  decideResolution(input: DecideResolutionInput): Promise<Snapshot> {
    return this.withSite(this.call('decideResolution', input));
  }

  async runScan(): Promise<{ snapshot: Snapshot; result: ScanResult }> {
    const { snapshot, result } = await this.call('runScan', {});
    return { snapshot: await this.withSite(Promise.resolve(snapshot)), result };
  }

  updateSettings(patch: Partial<Settings>): Promise<Snapshot> {
    return this.withSite(this.call('updateSettings', { patch }));
  }

  listProjects(): Promise<ProjectOption[]> {
    return this.call('listProjects', {});
  }

  explainDrift(driftId: string): Promise<Snapshot> {
    return this.call('explainDrift', { driftId });
  }

  retryResolution(resolutionId: string): Promise<Snapshot> {
    return this.call('retryResolution', { resolutionId });
  }

  /** Live data is never reset from the UI. */
  async reset(): Promise<Snapshot> {
    throw new Error('Reset is only available in the sample workspace.');
  }
}
