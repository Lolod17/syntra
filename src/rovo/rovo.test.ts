import { describe, expect, it } from 'vitest';
import type { ViewerAccess } from '../access';
import type { ProductClient } from '../ingest/client';
import { MemoryStore } from '../storage/store';
import { paypalDrift, seed } from '../test/scenario';
import { ACCESS_UNAVAILABLE, driftsForIssue, getDrift, listDrifts, type RovoDeps } from './actions';

const user = { principal: { accountId: 'acc-pm' } };
const client = {} as ProductClient;

function access(projects: string[], spaces: string[] = ['PAY']): ViewerAccess {
  return {
    visibleProjects: async (k) => new Set(k.filter((x) => projects.includes(x))),
    visibleSpaces: async (k) => new Set(k.filter((x) => spaces.includes(x))),
    displayNames: async () => new Map(),
  };
}

async function deps(a: ViewerAccess | (() => never) = access(['PAY'])): Promise<RovoDeps> {
  const store = new MemoryStore();
  const d = paypalDrift();
  await seed(store, [d, { ...d, id: 'd-closed', key: 'DRF-CLOSE', status: 'resolved' }]);
  return { store, userClient: () => client, access: typeof a === 'function' ? a : () => a };
}

describe('Rovo actions', () => {
  it('list-drifts returns verified summaries the caller can see, with labels', async () => {
    const out = await listDrifts(await deps(), {}, user);
    expect(out).toMatchObject({ total: 1, labels: { verified: expect.stringContaining('Verified'), aiHypothesis: expect.stringContaining('AI hypothesis') } });
    expect('verified' in out && out.verified[0]).toMatchObject({ severity: 'critical', missingItems: ['PayPal'], linkedIssues: ['PAY-214'] });
    expect(await listDrifts(await deps(), { includeClosed: 'true' }, user)).toMatchObject({ total: 2 });
    expect(await listDrifts(await deps(), { severity: 'info' }, user)).toMatchObject({ total: 0 });
    expect(await listDrifts(await deps(), { severity: 'loud' }, user)).toHaveProperty('error');
  });

  it('get-drift separates verified evidence from the AI hypothesis', async () => {
    const key = paypalDrift().key;
    const out = await getDrift(await deps(), { driftKey: key.toLowerCase() }, user);
    expect(out).toMatchObject({ verified: { key, finding: expect.stringContaining('Not found: PayPal'), itemsFoundInJira: ['Visa', 'Mastercard'] }, aiHypothesis: null });
    expect('verified' in out && out.verified.evidence.map((e) => e.source)).toEqual(['confluence:501', 'jira:PAY-214']);
    expect(await getDrift(await deps(), { driftKey: 'PAY-214' }, user)).toHaveProperty('error');
  });

  it('drifts-for-issue falls back to the issue Rovo is open on', async () => {
    expect(await driftsForIssue(await deps(), { context: { jira: { issueKey: 'PAY-214' } } }, user)).toMatchObject({ issue: 'PAY-214', total: 1 });
    expect(await driftsForIssue(await deps(), { issueKey: 'PAY-1' }, user)).toMatchObject({ total: 0 });
  });

  it('fails closed: no caller, access check failure, or hidden sources', async () => {
    expect(await listDrifts(await deps(), {}, undefined)).toEqual(ACCESS_UNAVAILABLE);
    // An accountId in the inputs is ignored.
    expect(await listDrifts(await deps(), { accountId: 'acc-pm' }, {})).toEqual(ACCESS_UNAVAILABLE);
    expect(await listDrifts(await deps(() => { throw new Error('consent needed'); }), {}, user)).toEqual(ACCESS_UNAVAILABLE);
    expect(await listDrifts(await deps(access([])), {}, user)).toMatchObject({ total: 0 });
    expect(await listDrifts(await deps(access(['PAY'], [])), {}, user)).toMatchObject({ total: 0 });
    // Hidden and missing drifts get the same answer.
    const hidden = await getDrift(await deps(access([])), { driftKey: paypalDrift().key }, user);
    expect(hidden).toEqual({ error: `No drift ${paypalDrift().key} that you can see.` });
  });
});
