import { describe, expect, it } from 'vitest';
import { storyFor } from './story';
import type { Drift, Snapshot } from './types';

const src = (kind: 'jira' | 'confluence', key: string, lastUpdated: string) => ({ kind, key, title: key === 'PAY-214' ? 'Cards' : 'Checkout PRD', container: 'PAY', version: kind === 'confluence' ? 'v14' : undefined, lastUpdated, updatedBy: 'Priya' });

const drift = {
  id: 'd1', key: 'DRF-1', title: 'PayPal missing', severity: 'critical', status: 'open', category: 'scope', project: 'PAY',
  detectedAt: '2026-12-02T07:41:00Z', updatedAt: '2026-12-02T07:41:00Z',
  requirement: { source: src('confluence', '501', '2026-12-02T07:40:00Z'), statement: 'Visa, Mastercard, PayPal', items: ['visa', 'mastercard', 'paypal'] },
  implementation: { source: src('jira', 'PAY-214', '2026-11-21T09:00:00Z'), statement: 'Visa and Mastercard', items: ['visa', 'mastercard'] },
  finding: 'Not found: PayPal', evidence: [], impactedIssueKeys: ['PAY-214'], relatedPageIds: ['501'], decisionIds: ['DEC-07'], resolutionId: 'r1',
} as unknown as Drift;

const snapshot = {
  decisions: [{ id: 'DEC-07', title: 'Launch wallets', date: '2026-11-28T10:00:00Z', owner: 'Sam', pageId: '9', summary: 'PayPal in the first release.' }],
  activity: [
    { id: 'a1', at: '2026-12-02T07:41:00Z', type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'detected', driftId: 'd1' },
    { id: 'a2', at: '2026-12-02T09:00:00Z', type: 'drift.acknowledged', actor: { name: 'Amara', kind: 'user' }, message: 'Amara acknowledged DRF-1', driftId: 'd1' },
    { id: 'a3', at: '2026-12-02T09:30:00Z', type: 'drift.acknowledged', actor: { name: 'Amara', kind: 'user' }, message: 'other drift', driftId: 'd2' },
  ],
  resolutions: [{ id: 'r1', driftId: 'd1', status: 'proposed', title: 'Add PayPal' }],
} as unknown as Snapshot;

describe('storyFor', () => {
  it('orders real events by time and marks the detection', () => {
    const { steps, next } = storyFor(snapshot, drift, ['PayPal']);
    expect(steps.map((s) => s.id)).toEqual(['impl-PAY-214', 'dec-DEC-07', 'req-501', 'detected', 'act-a2']);
    expect(steps.find((s) => s.id === 'detected')).toMatchObject({ highlight: true, missing: ['PayPal'] });
    expect(steps[2].title).toBe('Checkout PRD v14 updated');
    expect(next?.id).toBe('r1');
  });

  it('skips steps without a usable timestamp', () => {
    const bad = { ...drift, implementation: { ...drift.implementation, source: { ...drift.implementation.source, lastUpdated: '' } } };
    expect(storyFor(snapshot, bad, []).steps.some((s) => s.id.startsWith('impl'))).toBe(false);
  });
});
