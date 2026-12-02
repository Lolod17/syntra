import { describe, expect, it } from 'vitest';
import { compareScope, isAligned, normaliseItem } from './detect';

describe('normaliseItem', () => {
  it('lowercases, strips punctuation and resolves aliases', () => {
    expect(normaliseItem('  Master Card ')).toBe('mastercard');
    expect(normaliseItem('PayPal.')).toBe('paypal');
    expect(normaliseItem('MFA')).toBe('two-factor authentication');
  });
});

describe('compareScope', () => {
  it('detects the PayPal drift from the reference scenario', () => {
    const result = compareScope(['Visa', 'Mastercard', 'PayPal'], ['VISA', 'Master card']);
    expect(result.missing).toEqual(['PayPal']);
    expect(result.extra).toEqual([]);
    expect(result.coverage).toBeCloseTo(2 / 3);
    expect(isAligned(result)).toBe(false);
  });

  it('reports items added beyond the requirement', () => {
    const result = compareScope(['Email'], ['Email', 'SMS']);
    expect(result.extra).toEqual(['SMS']);
    expect(result.missing).toEqual([]);
  });

  it('treats identical scopes as aligned', () => {
    expect(isAligned(compareScope(['A', 'B'], ['b', 'a']))).toBe(true);
  });

  it('handles an empty requirement', () => {
    expect(compareScope([], []).coverage).toBe(1);
  });
});
