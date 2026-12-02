/**
 * Ingestion: reads watched Jira projects and labelled Confluence pages
 * (as the app) and mirrors them into Forge storage.
 *
 *  - fullSync     → queue consumer (run scan, hourly schedule)
 *  - issue/page   → product event triggers, one record at a time
 *
 * Records are replaced or deleted only for sources that were read completely
 * in this run, so a partial read never wipes data.
 */
import { RequestProductNotAllowedError } from '@forge/api';
import type { ConfluencePage, Decision, JiraIssue, Project, Settings, SyncStatus, Team } from '../../static/dashboard/src/domain/types';
import { keys } from '../storage/keys';
import { writeAll, type Store, type Write } from '../storage/store';
import { isStatus, type ProductClient } from './client';
import { decisionFrom, mapPage, pageLabels, readPage, readSpaceKeys, searchLabelledPageIds, type PageContent, type RawPage } from './confluence';
import { MAX_ISSUES_PER_PROJECT, readIssue, readProjectIssues, readProjects, readSiteOrigin, type IssueContent } from './jira';

export const teamId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'team';

/** The app is not connected to Confluence on this site, or lacks access. */
function isConfluenceUnavailable(e: unknown) {
  return e instanceof RequestProductNotAllowedError || isStatus(e, 401, 403, 404);
}

/** Stored record, with key, from a list of values. */
type Keyed<T> = { key: string; value: T };

export interface SyncResult {
  status: SyncStatus;
  siteOrigin?: string;
}

export class SyncEngine {
  constructor(
    private readonly store: Store,
    private readonly client: ProductClient,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private async existing<T>(prefix: string, keyOf: (v: T) => string): Promise<Keyed<T>[]> {
    return (await this.store.list<T>(prefix)).map((value) => ({ key: keyOf(value), value }));
  }

  /** Writes that replace `prefix` with `next`, skipping unchanged values; deletes stale keys only if `prune`. */
  private diff<T>(current: Keyed<T>[], next: Keyed<T>[], prune: boolean): Write[] {
    const before = new Map(current.map((c) => [c.key, JSON.stringify(c.value)]));
    const writes: Write[] = next.filter((n) => before.get(n.key) !== JSON.stringify(n.value)).map((n) => ({ key: n.key, value: n.value }));
    if (prune) {
      const keep = new Set(next.map((n) => n.key));
      for (const c of current) if (!keep.has(c.key)) writes.push({ key: c.key, value: undefined });
    }
    return writes;
  }

  async fullSync(settings: Settings): Promise<SyncResult> {
    const startedAt = this.clock().toISOString();
    const truncated: string[] = [];
    const notes: string[] = [];

    // ── Jira ────────────────────────────────────────────────────────────
    const watched = settings.watchedProjects;
    const found = watched.length ? await readProjects(this.client, watched) : [];
    const missing = watched.filter((k) => !found.some((p) => p.key === k));
    if (missing.length) notes.push(`Not found or not visible to SYNTRA: ${missing.join(', ')}.`);

    const issues: JiraIssue[] = [];
    const issueContent: IssueContent[] = [];
    const completeProjects = new Set<string>();
    let siteOrigin = found.length ? await readSiteOrigin(this.client) : undefined;
    for (const p of found) {
      const { issues: read, complete } = await readProjectIssues(this.client, p.key, siteOrigin);
      if (complete) completeProjects.add(p.key);
      else truncated.push(`${p.key}: only the ${MAX_ISSUES_PER_PROJECT} most recently updated issues were read`);
      for (const r of read) {
        issues.push(r.issue);
        issueContent.push(r.content);
        siteOrigin ??= r.issue.url ? new URL(r.issue.url).origin : undefined;
      }
    }

    // ── Confluence ──────────────────────────────────────────────────────
    let confluenceConnected = true;
    let pagesComplete = true;
    const pages: ConfluencePage[] = [];
    const pageContent: PageContent[] = [];
    const decisions: Decision[] = [];
    try {
      const kinds = [
        ['requirements', settings.requirementLabel],
        ['decision', settings.decisionLabel],
      ] as const;
      const raws: { raw: RawPage; kind: 'requirements' | 'decision' }[] = [];
      const seen = new Set<string>();
      for (const [kind, label] of kinds) {
        const { ids, complete } = await searchLabelledPageIds(this.client, label);
        if (!complete) {
          pagesComplete = false;
          truncated.push(`Label “${label}”: only the first ${ids.length} pages were read`);
        }
        for (const id of ids) {
          if (seen.has(id)) continue; // a page with both labels counts as requirements
          seen.add(id);
          try {
            raws.push({ raw: await readPage(this.client, id), kind });
          } catch (e) {
            if (!isStatus(e, 403, 404)) throw e;
            pagesComplete = false; // removed or restricted since the search ran
          }
        }
      }
      const spaceKeys = await readSpaceKeys(this.client, raws.map((r) => r.raw.spaceId).filter((x): x is string => !!x));
      for (const { raw, kind } of raws) {
        const { page, content } = mapPage(raw, spaceKeys.get(raw.spaceId ?? '') ?? '', kind, siteOrigin);
        pages.push(page);
        pageContent.push(content);
        if (kind === 'decision') decisions.push(decisionFrom(page, content));
      }
    } catch (e) {
      if (!isConfluenceUnavailable(e)) throw e;
      confluenceConnected = false;
      pagesComplete = false;
      notes.push('Confluence is not connected to SYNTRA on this site, so no pages were read.');
    }

    // ── Derived records ─────────────────────────────────────────────────
    const projects: Project[] = found.map((p) => ({ key: p.key, name: p.name, space: dominantSpace(p.key, pages) }));
    const teams: Team[] = [...new Set(issues.map((i) => i.team))].map((name) => ({ id: teamId(name), name, lead: '—' }));

    // ── Write ───────────────────────────────────────────────────────────
    const watchedSet = new Set(watched);
    const curIssues = await this.existing<JiraIssue>(keys.prefix.issue, (i) => keys.issue(i.key));
    const curIssueContent = await this.existing<IssueContent>(keys.prefix.issueContent, (c) => keys.issueContent(c.key));
    // Issues of watched projects that were not read completely are kept as they are.
    // Everything else not read in this run (deleted issues, unwatched projects) is removed.
    const projectOf = (issueKey: string) => issueKey.split('-')[0];
    const keepUnread = <T extends { key: string }>(cur: Keyed<T>[]) =>
      cur.filter((c) => watchedSet.has(projectOf(c.value.key)) && !completeProjects.has(projectOf(c.value.key)));
    const nextIssues = issues.map((i) => ({ key: keys.issue(i.key), value: i }));
    const nextIssueContent = issueContent.map((c) => ({ key: keys.issueContent(c.key), value: c }));

    const writes: Write[] = [
      ...this.diff(curIssues, [...nextIssues, ...keepUnread(curIssues)], true),
      ...this.diff(curIssueContent, [...nextIssueContent, ...keepUnread(curIssueContent)], true),
      ...this.diff(await this.existing<Project>(keys.prefix.project, (p) => keys.project(p.key)), projects.map((p) => ({ key: keys.project(p.key), value: p })), true),
      ...this.diff(await this.existing<Team>(keys.prefix.team, (t) => keys.team(t.id)), teams.map((t) => ({ key: keys.team(t.id), value: t })), true),
    ];
    if (confluenceConnected) {
      writes.push(
        ...this.diff(await this.existing<ConfluencePage>(keys.prefix.page, (p) => keys.page(p.id)), pages.map((p) => ({ key: keys.page(p.id), value: p })), pagesComplete),
        ...this.diff(await this.existing<PageContent>(keys.prefix.pageContent, (c) => keys.pageContent(c.id)), pageContent.map((c) => ({ key: keys.pageContent(c.id), value: c })), pagesComplete),
        ...this.diff(await this.existing<Decision>(keys.prefix.decision, (d) => keys.decision(d.id)), decisions.map((d) => ({ key: keys.decision(d.id), value: d })), pagesComplete),
      );
    }
    await writeAll(this.store, writes);

    const status: SyncStatus = {
      state: 'succeeded',
      startedAt,
      finishedAt: this.clock().toISOString(),
      counts: { projects: projects.length, issues: issues.length, pages: pages.filter((p) => p.kind === 'requirements').length, decisions: decisions.length },
      confluenceConnected,
      truncated: truncated.length ? truncated : undefined,
      message: notes.length ? notes.join(' ') : undefined,
    };
    return { status, siteOrigin };
  }

  // ── Event-driven updates ───────────────────────────────────────────────

  async upsertIssue(settings: Settings, issueKey: string, siteOrigin?: string): Promise<'stored' | 'ignored' | 'removed'> {
    const project = issueKey.split('-')[0];
    if (!settings.watchedProjects.includes(project)) return 'ignored';
    try {
      const { issue, content } = await readIssue(this.client, issueKey, siteOrigin);
      const writes: Write[] = [
        { key: keys.issue(issue.key), value: issue },
        { key: keys.issueContent(issue.key), value: content },
      ];
      const team = { id: teamId(issue.team), name: issue.team, lead: '—' };
      if (!(await this.store.get(keys.team(team.id)))) writes.push({ key: keys.team(team.id), value: team });
      await this.store.commit(writes);
      return 'stored';
    } catch (e) {
      if (!isStatus(e, 404)) throw e;
      return this.removeIssue(issueKey);
    }
  }

  async removeIssue(issueKey: string): Promise<'removed'> {
    await this.store.commit([
      { key: keys.issue(issueKey), value: undefined },
      { key: keys.issueContent(issueKey), value: undefined },
    ]);
    return 'removed';
  }

  async upsertPage(settings: Settings, pageId: string, siteOrigin?: string): Promise<'stored' | 'ignored' | 'removed'> {
    let raw: RawPage;
    try {
      raw = await readPage(this.client, pageId);
    } catch (e) {
      if (!isStatus(e, 403, 404)) throw e;
      return (await this.store.get(keys.page(pageId))) ? this.removePage(pageId) : 'ignored';
    }
    const labels = pageLabels(raw);
    const kind = labels.includes(settings.requirementLabel) ? 'requirements' : labels.includes(settings.decisionLabel) ? 'decision' : null;
    if (!kind) return (await this.store.get(keys.page(pageId))) ? this.removePage(pageId) : 'ignored';
    const spaceKeys = raw.spaceId ? await readSpaceKeys(this.client, [raw.spaceId]) : new Map<string, string>();
    const { page, content } = mapPage(raw, spaceKeys.get(raw.spaceId ?? '') ?? '', kind, siteOrigin);
    await this.store.commit([
      { key: keys.page(page.id), value: page },
      { key: keys.pageContent(page.id), value: content },
      { key: keys.decision(`DEC-${page.id}`), value: kind === 'decision' ? decisionFrom(page, content) : undefined },
    ]);
    return 'stored';
  }

  async removePage(pageId: string): Promise<'removed'> {
    await this.store.commit([
      { key: keys.page(pageId), value: undefined },
      { key: keys.pageContent(pageId), value: undefined },
      { key: keys.decision(`DEC-${pageId}`), value: undefined },
    ]);
    return 'removed';
  }
}

/** The Confluence space whose labelled pages reference this project's issues most often. */
export function dominantSpace(projectKey: string, pages: ConfluencePage[]): string {
  const counts = new Map<string, number>();
  for (const p of pages) {
    const hits = (p.linkedIssueKeys ?? []).filter((k) => k.startsWith(`${projectKey}-`)).length;
    if (hits && p.space) counts.set(p.space, (counts.get(p.space) ?? 0) + hits);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
