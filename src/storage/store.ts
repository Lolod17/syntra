/**
 * Storage port used by the SYNTRA service. Production uses Forge KVS
 * (`kvsStore.ts`); tests use `MemoryStore`. Keeping the service behind this
 * interface lets every rule be unit-tested without a Forge environment.
 */
export interface Write {
  key: string;
  /** `undefined` deletes the key. */
  value: unknown;
}

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  /** All values whose key starts with `prefix` (unordered). */
  list<T>(prefix: string): Promise<T[]>;
  /** Like `list`, with keys. */
  listEntries<T>(prefix: string): Promise<{ key: string; value: T }[]>;
  /** Applies all writes atomically (max 25, the Forge KVS transaction limit). */
  commit(writes: Write[]): Promise<void>;
  /**
   * Atomically creates `key` only if it does not exist (compare-and-set).
   * True when this call created it. With a TTL the claim expires on its own.
   */
  claim(key: string, value: unknown, ttlSeconds?: number): Promise<boolean>;
}

export const MAX_WRITES_PER_COMMIT = 25;

export class MemoryStore implements Store {
  readonly data = new Map<string, string>();
  private readonly expiry = new Map<string, number>();

  async claim(key: string, value: unknown, ttlSeconds?: number) {
    const until = this.expiry.get(key);
    if (until !== undefined && until <= Date.now()) {
      this.data.delete(key);
      this.expiry.delete(key);
    }
    if (this.data.has(key)) return false;
    this.data.set(key, JSON.stringify(value));
    if (ttlSeconds) this.expiry.set(key, Date.now() + ttlSeconds * 1000);
    return true;
  }

  async get<T>(key: string) {
    const raw = this.data.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }

  async list<T>(prefix: string) {
    return (await this.listEntries<T>(prefix)).map((e) => e.value);
  }

  async listEntries<T>(prefix: string) {
    const out: { key: string; value: T }[] = [];
    for (const [k, v] of this.data) if (k.startsWith(prefix)) out.push({ key: k, value: JSON.parse(v) as T });
    return out;
  }

  async commit(writes: Write[]) {
    if (writes.length > MAX_WRITES_PER_COMMIT) throw new Error('Too many writes in one commit.');
    for (const w of writes) {
      if (w.value === undefined) this.data.delete(w.key);
      else this.data.set(w.key, JSON.stringify(w.value));
    }
  }
}

/** Writes any number of keys in atomic chunks of MAX_WRITES_PER_COMMIT. Not atomic as a whole. */
export async function writeAll(store: Store, writes: Write[]): Promise<void> {
  for (let i = 0; i < writes.length; i += MAX_WRITES_PER_COMMIT) await store.commit(writes.slice(i, i + MAX_WRITES_PER_COMMIT));
}
