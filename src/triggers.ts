/**
 * Product event triggers. Each event refreshes or removes one record, read
 * again from the API as the app. Payload fields are used only to decide what
 * to fetch. Event contents are never stored as they arrive.
 */
import type { ProductClient } from './ingest/client';
import { SyncEngine } from './ingest/sync';
import { SyntraService } from './service';
import type { Store } from './storage/store';

export interface ProductEvent {
  eventType?: string;
  issue?: { id?: string; key?: string };
  content?: { id?: string; type?: string };
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,6}$/;
const PAGE_ID = /^[0-9]{1,20}$/;

/**
 * Applies one event, then (when something changed) queues a debounced
 * detection run so drifts follow edits without a full sync.
 */
export async function handleProductEvent(event: ProductEvent, store: Store, client: ProductClient, enqueueDetect?: () => Promise<void>): Promise<string> {
  const result = await applyEvent(event, store, client);
  if (enqueueDetect && (result === 'stored' || result === 'removed')) await new SyntraService(store).requestDetection(enqueueDetect);
  return result;
}

async function applyEvent(event: ProductEvent, store: Store, client: ProductClient): Promise<string> {
  const svc = new SyntraService(store);
  const settings = await svc.settings();
  if (!settings.autoScan) return 'auto-scan off';
  const engine = new SyncEngine(store, client);
  const type = event?.eventType ?? '';

  if (type.startsWith('avi:jira:')) {
    const key = event.issue?.key;
    if (!key || !ISSUE_KEY.test(key)) return 'ignored';
    if (type === 'avi:jira:deleted:issue') return settings.watchedProjects.includes(key.split('-')[0]) ? engine.removeIssue(key) : 'ignored';
    return engine.upsertIssue(settings, key, (await svc.meta()).siteOrigin);
  }

  if (type.startsWith('avi:confluence:')) {
    const id = event.content?.id;
    if (!id || !PAGE_ID.test(id) || (event.content?.type && event.content.type !== 'page')) return 'ignored';
    const meta = await svc.meta();
    return engine.upsertPage(settings, id, meta.siteOrigin);
  }
  return 'ignored';
}
