import api, { type Route } from '@forge/api';
import { ProductHttpError, type ProductClient, type WriteInit } from './client';

type Requester = ReturnType<typeof api.asApp>;

function wrap(requester: Requester): ProductClient {
  const call = async <T>(product: 'jira' | 'confluence', path: Route, write?: WriteInit): Promise<T> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (write) headers['Content-Type'] = 'application/json';
    const init = write ? { method: write.method, headers, body: JSON.stringify(write.body) } : { headers };
    const res = product === 'jira' ? await requester.requestJira(path, init) : await requester.requestConfluence(path, init);
    if (!res.ok) throw new ProductHttpError(product, res.status, path.value);
    // Some writes (POST /issueLink → 201) answer with an empty body.
    const text = res.status === 204 ? '' : await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  };
  return { jira: (p, w) => call('jira', p, w), confluence: (p, w) => call('confluence', p, w) };
}

/** Reads as the app, for ingestion (triggers, queue consumer). */
export const appClient = (): ProductClient => wrap(api.asApp());

/**
 * Reads as the current user, so Jira and Confluence apply that user's own
 * permissions. Use this only inside a resolver call, where Forge knows the user.
 */
export const userClient = (): ProductClient => wrap(api.asUser());
