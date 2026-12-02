/**
 * Minimal hash router. Hash routing works unchanged inside a Forge Custom UI
 * iframe (no server rewrites needed). Phase 2 can swap this for
 * `view.createHistory()` from @forge/bridge to sync with the host URL.
 */
import { createContext, useContext, useEffect, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';

export type Route =
  | { name: 'overview' }
  | { name: 'drifts' }
  | { name: 'drift'; id: string }
  | { name: 'graph'; focus?: string }
  | { name: 'impact'; id?: string }
  | { name: 'resolution'; id?: string }
  | { name: 'activity' }
  | { name: 'settings' }
  | { name: 'notFound' };

export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  switch (parts[0]) {
    case undefined:
    case 'overview':
      return { name: 'overview' };
    case 'drifts':
      return parts[1] ? { name: 'drift', id: decodeURIComponent(parts[1]) } : { name: 'drifts' };
    case 'graph':
      return { name: 'graph', focus: params.get('focus') ?? undefined };
    case 'impact':
      return { name: 'impact', id: parts[1] };
    case 'resolution':
      return { name: 'resolution', id: parts[1] };
    case 'activity':
      return { name: 'activity' };
    case 'settings':
      return { name: 'settings' };
    default:
      return { name: 'notFound' };
  }
}

const RouteContext = createContext<Route>({ name: 'overview' });

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseHash(window.location.hash));
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return <RouteContext.Provider value={route}>{children}</RouteContext.Provider>;
}

export const useRoute = () => useContext(RouteContext);
export const navigate = (to: string) => {
  window.location.hash = to;
};

export function Link({ to, children, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a href={`#${to}`} {...rest}>
      {children}
    </a>
  );
}
