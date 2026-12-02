import type { Drift } from '../domain/types';

export const CATEGORY: Record<Drift['category'], string> = {
  scope: 'Scope',
  'acceptance-criteria': 'Acceptance criteria',
  decision: 'Decision',
  documentation: 'Documentation',
  dependency: 'Dependency',
};
