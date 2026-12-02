import { kvs, WhereConditions } from '@forge/kvs';
import { MAX_WRITES_PER_COMMIT, type Store, type Write } from './store';

/**
 * Page size for prefix queries. The Forge docs state a maximum of 100 in the
 * text but 20 in a code comment, so try 100 and fall back to 20 for the rest
 * of this invocation if the platform rejects it.
 */
let pageSize = 100;
const FALLBACK_PAGE_SIZE = 20;
/** Hard stop so a runaway prefix can never exhaust the function's time budget. */
export const MAX_ITEMS_PER_PREFIX = 5000;

export const kvsStore: Store = {
  get: <T>(key: string) => kvs.get<T>(key),

  async list<T>(prefix: string) {
    return (await kvsStore.listEntries<T>(prefix)).map((e) => e.value);
  },

  async listEntries<T>(prefix: string) {
    const out: { key: string; value: T }[] = [];
    let cursor: string | undefined;
    while (out.length < MAX_ITEMS_PER_PREFIX) {
      const page = async (size: number) => {
        let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(size);
        if (cursor) q = q.cursor(cursor);
        return q.getMany<T>();
      };
      let res;
      try {
        res = await page(pageSize);
      } catch (e) {
        if (pageSize === FALLBACK_PAGE_SIZE) throw e;
        console.warn('[syntra] KVS rejected page size', pageSize, e instanceof Error ? e.message : e);
        pageSize = FALLBACK_PAGE_SIZE;
        res = await page(pageSize);
      }
      const { results, nextCursor } = res;
      for (const r of results) out.push({ key: r.key, value: r.value });
      if (!nextCursor) break;
      cursor = nextCursor;
    }
    return out;
  },

  async claim(key: string, value: unknown, ttlSeconds?: number) {
    try {
      await kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS', ...(ttlSeconds ? { ttl: { value: ttlSeconds, unit: 'SECONDS' as const } } : {}) });
      return true;
    } catch (e) {
      // The SDK doesn't document the error for an existing key, so confirm by reading.
      if ((await kvs.get(key)) !== undefined) return false;
      throw e;
    }
  },

  async commit(writes: Write[]) {
    if (writes.length === 0) return;
    if (writes.length > MAX_WRITES_PER_COMMIT) throw new Error('Too many writes in one commit.');
    if (writes.length === 1) {
      const [w] = writes;
      return w.value === undefined ? kvs.delete(w.key) : kvs.set(w.key, w.value);
    }
    let tx = kvs.transact();
    for (const w of writes) tx = w.value === undefined ? tx.delete(w.key) : tx.set(w.key, w.value);
    await tx.execute();
  },
};
