/**
 * Forge function entry points (referenced from manifest.yml).
 *
 *   handler   → resolver: the UI's invoke() target
 *   sync      → queue consumer: full read of Jira + Confluence, or a
 *               detection-only run after product events
 *   schedule  → hourly scheduled trigger: queues a sync when auto-scan is on,
 *               and the personal data report once a day
 *   onEvent   → product triggers: keeps single issues/pages fresh
 *   rovo*     → Rovo actions for the SYNTRA agent (read-only)
 */
import { privacy } from '@forge/api';
import { Queue } from '@forge/events';
import { productAccess } from './access';
import { asError } from './errors';
import { forgeLlm } from './ai/forgeLlm';
import { appClient, userClient } from './ingest/forgeClient';
import { SyncEngine } from './ingest/sync';
import { createResolver } from './resolvers';
import { SyntraService } from './service';
import { kvsStore } from './storage/kvsStore';
import { handleProductEvent, type ProductEvent } from './triggers';
import { driftsForIssue, getDrift, listDrifts } from './rovo/actions';

export const SYNC_QUEUE = 'syntra-sync';
const queue = new Queue({ key: SYNC_QUEUE });

/** One sync at a time per installation. */
const enqueueSync = async () => {
  await queue.push({ body: { kind: 'full-sync' }, concurrency: { key: 'full-sync', limit: 1 } });
};

/** Event-driven detection, delayed so a burst of edits becomes one run. */
const enqueueDetect = async () => {
  await queue.push({ body: { kind: 'detect' }, delayInSeconds: 60, concurrency: { key: 'full-sync', limit: 1 } });
};

export const handler = createResolver({ store: kvsStore, userClient, access: productAccess, enqueueSync, llm: forgeLlm() });

export async function sync(event?: { body?: { kind?: string } }) {
  // Start and end lines, so a runtime crash in the logs can be placed in a run.
  const kind = event?.body?.kind ?? 'full-sync';
  const started = Date.now();
  console.log(`[syntra] ${kind} started`);
  try {
    await runJob(event);
    console.log(`[syntra] ${kind} finished in ${Date.now() - started} ms`);
  } catch (e) {
    const err = asError(e);
    console.error(`[syntra] ${kind} failed after ${Date.now() - started} ms: ${err.message}`);
    // Rethrown so the queue retries the job. It must be an Error: some Forge
    // APIs (privacy.reportPersonalData on a 401) throw a raw fetch Response,
    // and the runtime exits with code 7 when a function throws a non-Error.
    throw err;
  }
}

async function runJob(event?: { body?: { kind?: string } }) {
  const svc = new SyntraService(kvsStore, { llm: forgeLlm() });
  if (event?.body?.kind === 'privacy') {
    await svc.runPrivacyReport(privacy.reportPersonalData);
    return;
  }
  if (event?.body?.kind === 'detect') await svc.runDetection();
  else await svc.runSync(new SyncEngine(kvsStore, appClient()));
  // AI explanations come after the verified findings are saved, and never block them.
  await svc.autoExplain().catch((e) => console.error('[syntra] auto-explain failed', e));
}

export async function schedule() {
  const svc = new SyntraService(kvsStore, { enqueueSync });
  await svc.scheduledSync();
  // Daily personal data report, on the queue so it has the consumer's time budget.
  if (await svc.privacyReportDue()) await queue.push({ body: { kind: 'privacy' } });
}

export async function onEvent(event: ProductEvent) {
  await handleProductEvent(event, kvsStore, appClient(), enqueueDetect);
}

// Rovo actions: read-only, filtered by the caller's own Jira and Confluence access.
const rovoDeps = { store: kvsStore, userClient, access: productAccess };
type ActionArgs = Parameters<typeof listDrifts>;
export const rovoListDrifts = (payload: ActionArgs[1], context: ActionArgs[2]) => listDrifts(rovoDeps, payload, context);
export const rovoGetDrift = (payload: ActionArgs[1], context: ActionArgs[2]) => getDrift(rovoDeps, payload, context);
export const rovoDriftsForIssue = (payload: ActionArgs[1], context: ActionArgs[2]) => driftsForIssue(rovoDeps, payload, context);
