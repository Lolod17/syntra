import { NeedsAuthenticationError } from '@forge/api';
import Resolver, { type Request } from '@forge/resolver';
import { RESOLVERS, type Envelope, type ResolverPayloads, type ResolverResults } from '../../static/dashboard/src/data/contract';
import { DomainError } from '../../static/dashboard/src/domain/operations';
import type { ViewerAccess } from '../access';
import type { LlmClient } from '../ai/explain';
import type { ProductClient } from '../ingest/client';
import { readProjects } from '../ingest/jira';
import { KeyError } from '../storage/keys';
import type { Store } from '../storage/store';
import { SyntraService, type Viewer } from '../service';

class AuthError extends Error {}

/**
 * Who is calling. Forge supplies `context` and the browser cannot change it.
 * Only licensed product users may use SYNTRA. The manifest declares no
 * `unlicensedAccess`, and this check enforces the same rule again.
 */
export function viewerFrom(context: Request['context']): Viewer {
  const accountId = context?.accountId;
  if (typeof accountId !== 'string' || !accountId) throw new AuthError('Sign in to Atlassian to use SYNTRA.');
  if (context.accountType && context.accountType !== 'licensed') throw new AuthError('SYNTRA is available to licensed product users only.');
  return { accountId };
}

/** Error messages that are safe to show users. Anything else is logged and replaced with a generic message. */
function toEnvelopeError(e: unknown): Envelope<never> {
  if (e instanceof DomainError || e instanceof KeyError || e instanceof AuthError) return { ok: false, error: e.message };
  console.error('[syntra] resolver failure', e);
  return { ok: false, error: 'SYNTRA could not complete the request. Try again in a moment.' };
}

type Key = keyof typeof RESOLVERS;
interface Ctx {
  svc: SyntraService;
  viewer: Viewer;
  asUser: ProductClient;
}
type Handler<K extends Key> = (ctx: Ctx, payload: ResolverPayloads[K]) => Promise<ResolverResults[K]>;

const HANDLERS: { [K in Key]: Handler<K> } = {
  getSnapshot: ({ svc, viewer }) => svc.snapshot(viewer),
  setDriftStatus: ({ svc, viewer }, p) => svc.setDriftStatus(viewer, p?.driftId, p?.status, p?.note),
  decideResolution: ({ svc, viewer }, p) =>
    svc.decideResolution(viewer, p?.resolutionId, {
      decision: p?.decision,
      approvedChangeIds: p?.approvedChangeIds,
      note: p?.note,
    }),
  runScan: ({ svc, viewer }) => svc.runScan(viewer),
  updateSettings: ({ svc, viewer }, p) => svc.updateSettings(viewer, p?.patch),
  // Listed as the viewer, so only projects they can browse appear.
  listProjects: ({ asUser }) => readProjects(asUser),
  explainDrift: ({ svc, viewer }, p) => svc.explainDrift(viewer, p?.driftId),
  retryResolution: ({ svc, viewer }, p) => svc.retryResolution(viewer, p?.resolutionId),
};

export interface ResolverDeps {
  store: Store;
  /** Product client acting as the calling user. */
  userClient: () => ProductClient;
  access: (asUser: ProductClient) => ViewerAccess;
  enqueueSync: () => Promise<void>;
  /** Forge LLMs; omitted in tests that don't need it. */
  llm?: LlmClient;
}

/** Wraps every handler with auth and error enveloping. Exported for tests. */
export function buildHandlers(deps: ResolverDeps) {
  const wrapped = {} as { [K in Key]: (req: Request<ResolverPayloads[K]>) => Promise<Envelope<ResolverResults[K]>> };
  for (const key of Object.keys(HANDLERS) as Key[]) {
    const fn = HANDLERS[key] as Handler<Key>;
    wrapped[key] = (async (req: Request<ResolverPayloads[Key]>) => {
      try {
        const viewer = viewerFrom(req.context);
        const asUser = deps.userClient();
        const svc = new SyntraService(deps.store, { access: deps.access(asUser), enqueueSync: deps.enqueueSync, llm: deps.llm, writer: asUser });
        return { ok: true, data: await fn({ svc, viewer, asUser }, req.payload) };
      } catch (e) {
        // Let Forge show its "Allow access" consent screen.
        if (e instanceof NeedsAuthenticationError) throw e;
        return toEnvelopeError(e);
      }
    }) as never;
  }
  return wrapped;
}

export function createResolver(deps: ResolverDeps) {
  const resolver = new Resolver();
  const handlers = buildHandlers(deps);
  for (const key of Object.keys(handlers) as Key[]) resolver.define(RESOLVERS[key], handlers[key]);
  return resolver.getDefinitions();
}
