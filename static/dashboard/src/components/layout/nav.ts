import { Activity, GitPullRequestArrow, LayoutGrid, Radar, Settings2, Target, Waypoints } from 'lucide-react';
import type { Route } from '../../app/router';

export const NAV = [
  { to: '/overview', label: 'Overview', Icon: LayoutGrid, match: ['overview'], module: null },
  { to: '/drifts', label: 'Drifts', Icon: Radar, match: ['drifts', 'drift'], module: 'Detect' },
  { to: '/graph', label: 'Context', Icon: Waypoints, match: ['graph'], module: 'Context' },
  { to: '/impact', label: 'Impact', Icon: Target, match: ['impact'], module: 'Impact' },
  { to: '/resolution', label: 'Resolutions', Icon: GitPullRequestArrow, match: ['resolution'], module: 'Resolve' },
  { to: '/activity', label: 'Activity', Icon: Activity, match: ['activity'], module: null },
  { to: '/settings', label: 'Settings', Icon: Settings2, match: ['settings'], module: null },
] as const;

export const navFor = (r: Route) => NAV.find((n) => (n.match as readonly string[]).includes(r.name));
