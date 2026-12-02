/**
 * Opens a Jira or Confluence URL in a new tab. Inside Forge the app runs in a
 * sandboxed iframe, so links go through the bridge router; locally they use
 * window.open. Only http(s) URLs are opened.
 */
export async function openExternal(url: string) {
  if (!/^https?:\/\//.test(url)) return;
  if (typeof window !== 'undefined' && '__bridge' in window) {
    const { router } = await import('@forge/bridge');
    await router.open(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
