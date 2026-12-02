/**
 * The "story" of a drift: what changed, in the order it happened, built only
 * from timestamps SYNTRA already holds (source edits, decisions, detection,
 * activity). Nothing here is inferred or generated, so every step is verified.
 */
import type { Drift, Resolution, Snapshot, SourceKind } from './types';

export type StoryKind = SourceKind | 'syntra' | 'person';

export interface StoryStep {
  id: string;
  at: string;
  kind: StoryKind;
  title: string;
  by?: string;
  quote?: string;
  /** Scope items the requirement names but the work does not (detection step only). */
  missing?: string[];
  highlight?: boolean;
}

export interface Story {
  steps: StoryStep[];
  /** A proposed fix still waiting for a person. Shown as the open last step. */
  next?: Resolution;
}

const valid = (at: string | undefined): at is string => !!at && !Number.isNaN(Date.parse(at));

export function storyFor(s: Snapshot, drift: Drift, missing: string[]): Story {
  const steps: StoryStep[] = [];
  const impl = drift.implementation.source;
  const req = drift.requirement.source;

  if (valid(impl.lastUpdated)) {
    steps.push({ id: `impl-${impl.key}`, at: impl.lastUpdated, kind: impl.kind, title: `${impl.key} last updated`, by: impl.updatedBy || undefined, quote: drift.implementation.statement });
  }
  for (const id of drift.decisionIds) {
    const d = s.decisions.find((x) => x.id === id);
    if (d && valid(d.date)) steps.push({ id: `dec-${d.id}`, at: d.date, kind: 'decision', title: `${d.id} decided: ${d.title}`, by: d.owner || undefined, quote: d.summary });
  }
  if (valid(req.lastUpdated)) {
    steps.push({ id: `req-${req.key}`, at: req.lastUpdated, kind: req.kind, title: `${req.title}${req.version ? ` ${req.version}` : ''} updated`, by: req.updatedBy || undefined, quote: drift.requirement.statement });
  }
  if (valid(drift.detectedAt)) {
    steps.push({ id: 'detected', at: drift.detectedAt, kind: 'syntra', title: 'Drift detected', quote: drift.finding, missing, highlight: true });
  }
  for (const e of s.activity) {
    if (e.driftId !== drift.id || e.type === 'drift.detected' || !valid(e.at)) continue;
    steps.push({ id: `act-${e.id}`, at: e.at, kind: e.actor.kind === 'syntra' ? 'syntra' : 'person', title: e.message, by: e.actor.kind === 'user' ? e.actor.name : undefined });
  }

  steps.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const resolution = s.resolutions.find((r) => r.id === drift.resolutionId);
  return { steps, next: resolution?.status === 'proposed' ? resolution : undefined };
}
