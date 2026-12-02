/**
 * Product API port. Readers talk to Jira and Confluence only through this
 * interface. In production it wraps `@forge/api` (`asApp()` for ingestion,
 * `asUser()` for permission checks); tests use a fake.
 *
 * Paths must be built with `route` from `@forge/api` (see forgeClient.ts),
 * which escapes every interpolated value.
 */
import type { Route } from '@forge/api';

/** Writes are POSTs with a JSON body; only SYNTRA Resolve sends them, as the approving user. */
export interface WriteInit {
  method: 'POST';
  body: unknown;
}

export interface ProductClient {
  jira<T>(path: Route, init?: WriteInit): Promise<T>;
  confluence<T>(path: Route, init?: WriteInit): Promise<T>;
}

/** A non-2xx response from a product API. */
export class ProductHttpError extends Error {
  constructor(
    readonly product: 'jira' | 'confluence',
    readonly status: number,
    readonly path: string,
  ) {
    super(`${product} API ${status} for ${path.split('?')[0]}`);
  }
}

export const isStatus = (e: unknown, ...statuses: number[]) => e instanceof ProductHttpError && statuses.includes(e.status);
