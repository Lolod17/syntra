# SYNTRA: architecture and implementation plan

> **Keep every change in context.**
> SYNTRA is an AI context intelligence layer for Jira and Confluence. It detects when requirements, documentation, decisions and delivery drift apart. It then explains the drift, traces its impact and proposes fixes. People approve every fix before anything changes.

## Competition constraints (Codegeist 2026)

Checked on 2026-12-02. Devpost blocked automated reads, so re-check the official rules page by hand: https://codegeist2026.devpost.com/rules

| Item | Status |
|---|---|
| Submission deadline | **Dec 22, 2026, 12:00pm PT** (from the official Atlassian community post) |
| Platform | Must run on **Atlassian Forge** and use context from Jira, Confluence, JSM, Bitbucket, Teamwork Graph or Rovo |
| Video | Public YouTube video, **under 5 minutes** |
| Install | Installation link from the developer console, plus testing instructions (third-party source, not verified) |
| Bonus prizes | Best Rovo Agent, Best MCP App, Best Teamwork Graph Integration, Best Marketplace App. Rovo is optional but worth targeting. |
| Judging (third-party source) | Technical implementation, Design, Impact, Originality, Presentation: 20% each |

## Target Forge architecture

```
manifest.yml
├─ jira:globalPage        → resource: static/dashboard/build   (Custom UI, this app)
├─ confluence:globalPage  → same resource, route "syntra"
├─ jira:issuePanel        → compact drift panel on affected issues (UI Kit)
├─ trigger                → avi:confluence:updated:page, avi:jira:updated:issue
├─ function (resolver)    → src/resolvers/*   (invoke() target for the UI)
├─ rovo:agent             → "SYNTRA" agent; actions below
├─ action                 → get-drifts, explain-drift, propose-resolution (verb GET / TRIGGER)
└─ storage                → @forge/kvs (drift records, resolutions, activity, settings)

src/
├─ resolvers/            UI ↔ backend boundary (mirrors data/repository.ts)
├─ ingest/               Confluence + Jira readers (api.asApp / asUser requestJira / requestConfluence)
├─ detect/               shared deterministic comparator (domain/detect.ts)
├─ ai/                   Forge LLM / Rovo prompts → always labelled ai_hypothesis
└─ sync/                 apply approved changes only (asUser, permission-checked)
```

### Key decisions

1. **Custom UI, not UI Kit, for the main dashboard.** Forge Custom UI accepts any React build in an isolated iframe, which allows the SYNTRA brand system. Forge's CSP applies:
   - No external scripts or fonts, so the app uses a system font stack and bundles its icons.
   - Avoid inline styles. Bars and charts are drawn as SVG attributes, so the app needs no `unsafe-inline` styles.
   - Assets use relative paths (`base: './'` in Vite).

   Small in-product surfaces, such as the issue panel, will use UI Kit and Atlassian Design System components so they feel native inside Jira.
2. **Hash routing.** It works inside the Forge iframe without server rewrites. It can later be swapped for `view.createHistory()`.
3. **Repository boundary.** The UI calls only `SyntraRepository`.
   - `SampleRepository` runs in the browser on fictional data.
   - `ForgeRepository` will run in Phase 2 and call resolvers through `invoke()`.
   - The UI code does not change between the two.
4. **Verified vs hypothesis is a type-level concept.**
   - `Provenance = 'verified' | 'ai_hypothesis'`.
   - Scope differences come from a deterministic set comparison (`domain/detect.ts`, unit-tested), so they are verified.
   - Explanations, resolutions and inferred evidence are hypotheses. They always carry a confidence score and a distinct dashed visual treatment.
5. **Human-in-the-loop resolution.**
   - The reviewer picks which proposed changes to include.
   - Approval needs a confirmation step, and rejection needs a reason.
   - Every decision is written to the activity log before any sync.
   - In sample mode the UI says plainly that nothing is written to Jira or Confluence.
6. **Rule-based risk score.** Impact risk is a transparent sum of named factors: severity, work in flight, already shipped, cross-team, contradicts a decision, and effort. It is not an opaque AI number, so it is labelled *Verified*.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Brand, design system, dashboard UI with sample data and working interactions | **Done** |
| 2 | Forge app scaffold, manifest, resolvers, `ForgeRepository`, KVS schema | **Done** (not yet deployed: needs `forge login`) |
| 3 | Jira and Confluence ingestion: page and issue readers, event triggers, permission-aware reads | **Done** (not yet deployed) |
| 4 | Drift Detection Engine: requirement-item extraction, comparator, severity rules, dedupe | **Done** (not yet deployed) |
| 5 | Rovo agent and actions, plus AI context analysis (Forge LLM if available, otherwise Rovo) | **Done** (not yet deployed) |
| 6 | Impact Analysis on live dependency links, plus AI Resolution with an approved-change sync | **Done** (not yet deployed) |
| 7 | Tests, security review (scopes, egress, CSP), performance, demo video, submission | **Code and docs done.** Deploy, live checks and video are yours (they need `forge login`) |

## Phase 2: what exists now

```
Browser (Custom UI iframe)                 Forge function "resolver"
┌──────────────────────────┐   invoke()   ┌────────────────────────────────────────┐
│ selectRepository()       │ ───────────▶ │ resolvers/index.ts                     │
│  inside Atlassian →      │              │  viewerFrom(context): licensed only    │
│   ForgeRepository        │ ◀─────────── │  envelope {ok,data} | {ok:false,error} │
│  elsewhere →             │   Envelope   │ service.ts → domain/operations.ts      │
│   SampleRepository       │              │ storage/kvsStore.ts → @forge/kvs       │
└──────────────────────────┘              └────────────────────────────────────────┘
```

- **Mode selection.** `selectRepository()` looks for the host-injected `window.__bridge`, the same check `@forge/bridge` uses. Inside Atlassian, SYNTRA always uses live data and never falls back to the sample workspace. The sample corpus is a separate lazy chunk.
- **One set of rules.** `domain/operations.ts` holds status changes, approval rules and settings validation. It is pure code that both `SampleRepository` and `service.ts` use, so behaviour cannot drift between demo and live.
- **Trust boundary.** Everything in a resolver payload is untrusted:
  - Ids are checked against `^[A-Za-z0-9._-]{1,120}$` before a KVS key is built.
  - Notes are capped at 500 characters.
  - Settings patches are whitelisted and type-checked.
  - Change ids must belong to the resolution.
  - Callers must have an `accountId` and, when Forge reports one, `accountType: licensed`.
  - Unknown errors are logged server-side and replaced with a generic message.
- **KVS schema v1** (see `src/storage/keys.ts`):
  - One key per record: `drift:`, `resolution:`, `activity:{at}:{id}`, `settings`, `meta`, plus the ingestion prefixes, which stay empty until Phase 3.
  - Multi-key updates go through `kvs.transact()`. A transaction allows at most 25 operations.
  - Mutations return a snapshot built in memory, because KVS queries are eventually consistent.
  - The resolution being decided is re-read with a strongly consistent `kvs.get`.
- **No invented data in live mode.**
  - The trend chart is computed from stored drift records.
  - Scans say plainly when no requirements have been ingested.
  - Empty pages say "No sources connected yet" and never claim "everything is aligned".
  - (Phase 2 note, superseded in Phase 6.) Approvals were recorded only. Phase 6 writes approved changes; see below.
- **People.** Activity stores `accountId`. The viewer sees their own actions as "You" and other people's as "Team member" until display-name lookup arrives with the Phase 3 read scopes. This phase needs no user-read scope.
- **Verification without a Forge login.**
  - `scripts/validate-manifest.cjs` checks `manifest.yml` against the JSON schema bundled with `@forge/cli`.
  - The backend was bundled with the same webpack and ts-loader rules the Forge bundler uses: 25 KB, `handler` exported, no sample data inside.
  - `forge lint` and `forge deploy` need `forge login`, so they were not run.

## Phase 3: ingestion

```
Confluence (label: syntra-requirements / syntra-decision)        Jira (watched projects)
        │ CQL search → v2 page body (storage)                          │ /rest/api/3/search/jql
        ▼                                                              ▼
   ingest/confluence.ts ──┐                                   ┌── ingest/jira.ts
                          ├─► ingest/sync.ts (SyncEngine, asApp) ◄─┘
                          │     full sync: queue consumer `sync` (900 s), hourly schedule, Run scan
                          │     single record: triggers on issue/page created/updated/deleted
                          ▼
                 Forge KVS: issue:, page:, decision:, project:, team:, content:issue:, content:page:
                          │
                          ▼ getSnapshot (resolver)
                 access.ts: filter to the viewer's browsable projects and viewable spaces (asUser),
                            look up display names at read time (never stored)
```

- **One app, two products.** `app.compatibility` makes Jira required and Confluence optional. Per Atlassian's app-compatibility docs, the installation ID is shared, and data from optional products is tied to the required product's location. If Confluence isn't connected, sync reports "Confluence is not connected" and carries on with Jira only.
- **How pages are found.**
  - Requirement pages carry a label (default `syntra-requirements`). Decision logs carry another label (default `syntra-decision`). Both labels are configurable in Settings.
  - Discovery uses CQL search (`/wiki/rest/api/search`), because the v2 API cannot look up a label by name.
  - Bodies are read through `/wiki/api/v2/pages/{id}?body-format=storage&include-labels=true`.
- **What is stored per record.**
  - Issues: key, summary, type, status (normalised from the status category), priority, component as team, the "blocked by" and "depends on" links, due date, and URL.
  - The assignee is stored as an account ID only.
  - The text used for detection (the issue description, and page bodies capped at 60k characters) is stored apart from the records under `content:`, so snapshots stay small.
  - Jira keys mentioned in a page, whether as Jira macros or links, are kept as `linkedIssueKeys`. They map each project to its Confluence space.
- **Limits.**
  - Up to 300 most recently updated issues per project.
  - Up to 100 pages per label.
  - When a limit is hit, the sync status says so.
  - Records are pruned only for sources that were read completely, so a partial read never wipes data.
- **Permission-aware.**
  - Ingestion reads as the app.
  - Every snapshot is filtered as the viewer:
    - Jira projects come from `project/search?keys=` and include only those the viewer can browse.
    - Confluence spaces come from `v2/spaces?keys=` and include only those the viewer can view.
  - Hidden drifts, resolutions and activity are dropped, not masked. Acting on a hidden drift answers "not found".
  - A viewer can add only projects they can browse to the watched list.
  - If the viewer has not yet allowed access, Forge's consent error is rethrown so Forge shows its own "Allow access" screen.
- **Personal data.** Only Atlassian account IDs are stored. Names are resolved for each request through `user/bulk` and never written to storage.
- **Scopes.** Each scope maps to a call the code makes:

  | Scope | Used for |
  |---|---|
  | `storage:app` | KVS |
  | `read:jira-work` | Issue search, issue read, project list, issue events |
  | `read:jira-user` | `user/bulk` display names |
  | `read:confluence-content.summary` | Page events |
  | `search:confluence` | CQL |
  | `read:page:confluence` | v2 page bodies |
  | `read:space:confluence` | v2 spaces |

  Trashed and deleted page events would need `write:confluence-content`. Instead, the hourly full sync removes pages that are gone or no longer labelled.

### Known limitations (to address later)

- ~~Personal data reporting.~~ Done in Phase 7 (`src/privacy.ts`, daily).
- `extractIssueKeys` also matches look-alikes such as `UTF-8`. Linking code must only use keys of known projects.
- ~~`data:` SVG chevron.~~ Replaced with a CSS chevron in Phase 7.

- ~~Two reviewers could decide the same resolution at once.~~ Fixed in Phase 6 with an atomic `FAIL_IF_EXISTS` claim.
- Display names for other users. Phase 3 adds the `read:jira-user` scope and calls the user API.

## Phase 4: drift detection

The full rules, written for product managers, are in [DETECTION.md](DETECTION.md).

```
fullSync ──► runDetection ──► requirement:{id}, drift:{id}, activity, meta.detection
product event ──► upsert record ──► requestDetection (debounced) ──► queue {kind:'detect'} after 60 s ──► runDetection
```

| File | Role |
|---|---|
| `src/ingest/text.ts` `storageToBlocks` | Turns Confluence storage XHTML into headings, list items, paragraphs and table cells |
| `src/detect/extract.ts` | Splits pages into sections and scope items, assigns stable requirement IDs, links Jira work (section, then page, then issues citing an ID) |
| `src/detect/match.ts` | Token matching with stemming, stopwords and aliases. The coverage threshold depends on sensitivity |
| `src/detect/engine.ts` | `detect()`: a pure function from stored content to requirements, drifts and events. Sets severity by named rules, quotes evidence, and runs the lifecycle |
| `SyntraService.runDetection` | Loads the inputs, runs `detect`, writes only what changed, prunes activity, and records `meta.detection` |

### Decisions

- **Deterministic first.** A drift exists only when rules find it. `finding` and `severityReasons` are *Verified*. `explanation` (AI) is optional and is cleared whenever the drift's fingerprint changes, so stale AI text never describes a new mismatch.
- **One drift per requirement.** The ID is a hash of the requirement ID. This dedupes repeated runs, and a dismissal stays until the set of missing items changes.
- **Untracked requirements are not counted as aligned.** Alignment is aligned ÷ (aligned + drifting).
- **Access.** A drift is visible only when the viewer can browse its project and view the requirement page's space. Evidence the viewer can't see is removed.
- **Event-driven detection is debounced.** At most one queued run every 20 minutes per installation, and none while a full sync is in flight, because a full sync runs detection anyway.

### Known limitations

- Matching is lexical. A synonym the alias list does not know, such as "Amex" for "American Express", counts as missing. AI-assisted matching is a Phase 5 option, and it will be tagged as a hypothesis.
- Only list items, task items and first-column table cells are scope items. Requirements written only as prose are not read. DETECTION.md tells PMs how to format pages.
- Jira comments and acceptance-criteria custom fields are not read yet.

## Phase 5: AI explanations and Rovo

```
detection ──► drifts saved (Verified)
                 │
                 ├─► autoExplain (queue consumer, ≤5 per run, critical first) ─┐
                 └─► "Explain with AI" (resolver explainDrift) ──────────────┴─► Forge LLMs (claude-haiku-5-5)
                                                                                    │ parse + grounding check
                                                                                    ▼
                                                                drift.explanation (ai_hypothesis, fingerprint)

Rovo chat ──► SYNTRA agent ──► actions (GET) ──► same per-viewer snapshot as the dashboard, as the user (asUser)
```

| Piece | Where |
|---|---|
| Prompt, output parsing, grounding check | `src/ai/explain.ts` |
| Forge LLMs client (`@forge/llm`, loaded on first use) | `src/ai/forgeLlm.ts` |
| `explainDrift`, `autoExplain`, daily cap | `src/service.ts` |
| Rovo actions `list-drifts`, `get-drift`, `drifts-for-issue` | `src/rovo/actions.ts` |
| Manifest: `llm`, `rovo:agent`, `action` | `manifest.yml` |

### Decisions

- **Forge LLMs, not an external API.** Requests stay on Atlassian's platform, no egress is declared, and the app keeps "Runs on Atlassian" eligibility. The `llm` module is in the first deployed version, because adding it later forces a major version that admins must approve.
- **AI explains, it never detects.** The prompt holds only the drift's verified finding, severity rules and quoted evidence. Source text is fenced and marked as data. Replies must be JSON, at most 900 characters, and may not name Jira issues that are absent from the evidence. A reply that fails any of these checks is discarded, and nothing is stored.
- **Stale AI never survives.** Each explanation stores the drift fingerprint it explains. When the mismatch changes, detection drops it.
- **Confidence is the model's own estimate**, clamped to 0.1–0.9 and labelled as such. Explanations below the *Minimum AI confidence* setting are flagged as weak leads.
- **Cost control.** Forge LLM usage is billed to the developer, so there are at most 100 calls per installation per day, at most 5 automatic explanations per detection run, and none for `info` drifts. Admins can turn AI explanations off in Settings.
- **Rovo is read-only and fails closed.** Actions take the caller from the Forge context, never from inputs. They filter with the caller's own permissions (`asUser`), exactly like the dashboard. If permissions can't be checked, the action returns no drift data. The agent prompt makes Rovo keep *verified* and *AI hypothesis* apart and never present its own reasoning as SYNTRA's.

### Known limitations

- Not yet verified on a live site: that `asUser()` is usable inside Rovo action functions, and where the action context carries `accountId`. The docs don't state either. Both fail closed. Check them first after `forge deploy`.
- The sample workspace does not call a model. Its explanations are hand-written sample data, and "Explain with AI" says so.
- Rovo and Forge LLMs need the site to have Rovo and AI features enabled.

## Phase 6: resolution and approved-change sync

```
detection ──► planResolutions ──► resolution:{id} (rule-based, status proposed)
                                       │  reviewer selects changes
                                       ▼
decideResolution ── claim:decision:{id} (FAIL_IF_EXISTS) ──► approved, applyState applying
                                       │  claim:apply:{id} (TTL 120 s)
                                       ▼
applyChanges as the approver (asUser): create issue ─► link "Relates" ─► comment (names new issue) ─► page comment
                                       │  per-change results
                                       ▼
resolution.applied event ─► product event for the new issue ─► detection counts it as linked work ─► drift resolved
```

| Piece | Where |
|---|---|
| Proposals and their lifecycle | `src/resolve/propose.ts` |
| Writing changes (ADF, storage format, issue type, link) | `src/resolve/apply.ts` |
| Decide, apply, retry | `SyntraService.decideResolution` / `retryResolution` |
| Atomic claim | `Store.claim` (`kvs.set` with `keyPolicy: 'FAIL_IF_EXISTS'`) |

### Decisions

- **Proposals are rule-based and add content only.** A proposal offers three changes:
  - create a Jira issue for the missing scope, linked "Relates" to the work;
  - comment on that work;
  - comment on the requirement page, asking for confirmation.

  Nothing edits or deletes what people wrote. Proposals are tagged as rule-based, not AI.
- **Proposal lifecycle.** There is one open proposal per drift fingerprint. It is withdrawn when the drift changes or closes. A proposal that was rejected or approved is not offered again for the same mismatch.
- **Written as the approver.** Writes use `asUser()`, so Jira and Confluence enforce that person's permissions and show them as the author. The decision is saved *before* any write, so a crash can't lose it.
- **Race-safe without custom entities.** `kvs.set(..., { keyPolicy: 'FAIL_IF_EXISTS' })` is an atomic create-if-absent. The first reviewer to claim `claim:decision:{id}` decides; everyone else gets "already decided". Input is validated before the claim, so a bad request doesn't use it up. Applying holds a 120-second TTL lock, so a retry can't run alongside it.
- **Partial failures are visible.** Every change records `applied` or `failed` with a user-safe reason. Retry repeats only the failed changes, and the retried comment still names the issue created earlier.
- **Closing the loop.** An issue SYNTRA created from an approved resolution counts as linked work for that requirement. Once the trigger reads it back, detection resolves the drift and says why.
- **Impact on live data.** `impactFor` already uses live data: dependency links from ingestion, components as teams, and status for in-flight and shipped work. It shows one hop of dependents within watched projects.

### New scopes

| Scope | Why |
|---|---|
| `write:jira-work` | Create an issue, an issue link and a comment, only after approval and as the approver |
| `write:comment:confluence` | Footer comment on the requirement page (v2 API) |

### Known limitations

- Projects that require extra fields on create (such as custom required fields) reject the new issue. SYNTRA reports this and suggests creating the issue manually.
- Story points and team leads are not read on live data yet (the story points custom field differs per site). Impact shows "—" for them.
- Dependents outside watched projects are not shown.

### Open questions

- Forge LLM availability and models for this app. Adding it forces a major version, so decide early.
- KVS vs Forge SQL. KVS is enough for the current access patterns. SQL helps if activity queries grow.
- Whether to add `rovo:mcp` for the MCP bonus. It is in Preview, with one module and up to 50 tools.
