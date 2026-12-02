/** The reference scenario as stored records: PRD needs PayPal, PAY-214 covers cards only. */
import type { ConfluencePage, Drift, JiraIssue } from '../../static/dashboard/src/domain/types';
import { detect } from '../detect/engine';
import { mapPage } from '../ingest/confluence';
import { mapIssue } from '../ingest/jira';
import { DEFAULT_SETTINGS } from '../service';
import { keys } from '../storage/keys';
import type { MemoryStore } from '../storage/store';
import { rawIssue, rawPage } from './fakes';

export const SCENARIO_NOW = '2026-12-02T10:00:00.000Z';

const PRD = `<h2>Supported payment methods</h2><ul><li>Visa</li><li>Mastercard</li><li>PayPal</li></ul>
<p><ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">PAY-214</ac:parameter></ac:structured-macro></p>`;

export function paypalDrift(): Drift {
  const page = mapPage(rawPage('501', ['syntra-requirements'], PRD), 'PAY', 'requirements', 'https://acme.atlassian.net');
  const issue = mapIssue(rawIssue('PAY-214'));
  let n = 0;
  const out = detect({
    settings: { ...DEFAULT_SETTINGS, watchedProjects: ['PAY'] },
    now: SCENARIO_NOW,
    pages: [page.page as ConfluencePage],
    pageContent: new Map([[page.content.id, page.content]]),
    issues: [issue.issue as JiraIssue],
    issueContent: new Map([[issue.content.key, issue.content]]),
    decisions: [],
    existing: [],
    newId: () => `s${++n}`,
  });
  return out.drifts[0];
}

/** Stores drifts plus the settings that watch PAY. */
export async function seed(store: MemoryStore, drifts: Drift[], settings: Partial<typeof DEFAULT_SETTINGS> = {}) {
  await store.commit([
    { key: keys.settings, value: { ...DEFAULT_SETTINGS, watchedProjects: ['PAY'], ...settings } },
    ...drifts.map((d) => ({ key: keys.drift(d.id), value: d })),
  ]);
}
