import { describe, expect, it } from 'vitest';
import { asError } from './errors';

describe('asError', () => {
  it('keeps real errors', () => {
    const e = new TypeError('boom');
    expect(asError(e)).toBe(e);
  });
  it('turns a thrown fetch Response into an Error with its status', () => {
    const e = asError({ status: 401, statusText: 'Unauthorized', headers: {}, body: {} });
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe('HTTP 401 Unauthorized');
  });
  it('handles strings and anything else', () => {
    expect(asError('nope').message).toBe('nope');
    expect(asError(undefined).message).toBe('Unknown error');
  });
});
