import type { SyntraRepository } from './repository';

/**
 * True when this page runs inside an Atlassian product as Forge Custom UI.
 * The host injects `window.__bridge`, which is what `@forge/bridge` itself
 * checks before it makes a call.
 */
export function isInsideForge(): boolean {
  const bridge = (globalThis as { __bridge?: { callBridge?: unknown } }).__bridge;
  return typeof bridge?.callBridge === 'function';
}

/**
 * Inside Atlassian, SYNTRA always uses live Forge data. It never falls back
 * to the sample workspace. Outside Atlassian (local development or a demo),
 * it uses the sample repository, which the UI labels as sample data.
 * Each repository is a separate chunk, so the live build never loads the
 * sample corpus.
 */
export async function selectRepository(): Promise<SyntraRepository> {
  if (isInsideForge()) {
    const { ForgeRepository } = await import('./forge/ForgeRepository');
    return new ForgeRepository();
  }
  const { SampleRepository } = await import('./mock/SampleRepository');
  return new SampleRepository();
}
