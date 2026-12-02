import { describe, expect, it } from 'vitest';
import type { Drift } from './types';
import { changeDriftStatus, sanitiseSettingsPatch, trendFromDrifts } from './operations';

const meta = { at: '2026-12-02T10:00:00.000Z', eventId: 'e1', actor: { name: 'You', kind: 'user' as const } };
const drift = { id: 'd1', key: 'DRF-1', status: 'open', severity: 'critical', detectedAt: '2026-12-01T09:00:00.000Z' } as Drift;

describe('operations', () => {
  it('logs status changes with the note', () => {
    const { drift: d, event } = changeDriftStatus(drift, 'acknowledged', ' Looking into it ', meta);
    expect(d.status).toBe('acknowledged');
    expect(d.statusNote).toBe('Looking into it');
    expect(event).toMatchObject({ type: 'drift.acknowledged', driftId: 'd1' });
    expect(event.message).toContain('Looking into it');
  });

  it('rejects unknown statuses and oversized notes', () => {
    expect(() => changeDriftStatus(drift, 'deleted' as never, undefined, meta)).toThrow('Unknown');
    expect(() => changeDriftStatus(drift, 'acknowledged', 'x'.repeat(501), meta)).toThrow('500');
  });

  it('keeps only known settings fields', () => {
    expect(sanitiseSettingsPatch({ autoScan: true, extra: 1 })).toEqual({ autoScan: true });
    expect(() => sanitiseSettingsPatch({ autoScan: 'yes' })).toThrow();
  });

  it('buckets detections by UTC day', () => {
    const t = trendFromDrifts([drift], new Date('2026-12-02T12:00:00Z'), 7);
    expect(t).toHaveLength(7);
    expect(t.at(-2)).toEqual({ date: '2026-12-01', critical: 1, warning: 0, info: 0 });
  });
});
