/** Turns anything thrown into an Error with a short, safe message. */
export function asError(e: unknown): Error {
  if (e instanceof Error) return e;
  if (e && typeof e === 'object' && 'status' in e && typeof (e as { status: unknown }).status === 'number') {
    const r = e as { status: number; statusText?: string };
    return new Error(`HTTP ${r.status}${r.statusText ? ` ${r.statusText}` : ''}`);
  }
  return new Error(typeof e === 'string' ? e : 'Unknown error');
}
