# SYNTRA

**AI Context Intelligence Platform for Atlassian. Keep every change in context.**

SYNTRA watches Confluence requirements, decision logs and Jira delivery work. It flags where they have drifted apart, explains why, and traces the impact. It then proposes fixes, and a person approves each one.

It has four engines:

| Engine | What it does |
|---|---|
| **Detect** | Finds mismatches between requirements, docs and implementation |
| **Context** | Links decisions, pages, requirements and issues into one graph |
| **Impact** | Shows which issues, teams and decisions a drift affects |
| **Resolve** | Proposes changes, which apply only after human approval |

> **Status: Phase 7 (feature-complete, not yet deployed).** SYNTRA is a Forge app that reads watched Jira projects and labelled Confluence pages, extracts requirements, and detects scope drift with deterministic rules. Each person sees only what they can see in Jira and Confluence.
> - **Inside Atlassian** it shows **live** data. Drifts are rule-based findings tagged *Verified*. Forge LLMs add optional explanations tagged *AI hypothesis*, and a Rovo agent answers questions about drift. Approved fixes are written to Jira and Confluence as the approver, and only after approval. [docs/DETECTION.md](docs/DETECTION.md) explains the rules for product managers.
> - **Outside Atlassian** (local dev) it runs the **fictional sample workspace**, labelled as sample data everywhere.
>
> See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the architecture and phase plan.

## Run locally (sample workspace)

Requires Node 20 or newer (tested on Node 22).

```bash
cd static/dashboard
npm install
npm run dev        # http://localhost:5180
```

| Command | Purpose |
|---|---|
| `npm run build` | Typecheck and build to `static/dashboard/build` (the future Forge Custom UI resource) |
| `npm test` | Unit tests for the detection engine |
| `?simulate=error` / `?simulate=empty` | Add to the URL to see the error state, or a workspace with nothing ingested yet |
| Settings → Reset | Restores the sample workspace. State is kept in localStorage. |
| `⌘K` / `Ctrl+K` | Command palette |

## Forge app (live)

Run these from the repository root:

```bash
npm install                    # backend deps + Forge CLI (local)
npm run check                  # typecheck, backend tests, UI build, UI tests, manifest schema check
```

Deploying needs your own Atlassian account. The Forge CLI 16 requires Node ^22.23.4, ^24.22.1 or ≥26.12.1:

```bash
npx forge login                # paste your Atlassian API token
npx forge register             # writes the real app.id into manifest.yml
npm run build:ui
npx forge deploy
npx forge install              # pick your Jira and/or Confluence site
```

After install, open **Apps → SYNTRA** in Jira, or `/wiki/apps/…/syntra` in Confluence. To connect Confluence, run `npx forge install -p confluence`, or connect it from Atlassian Administration. Then:

1. In **Settings → Sources**, choose the Jira projects to watch.
2. Label your requirement pages `syntra-requirements` and your decision logs `syntra-decision`, or set your own labels.
3. Click **Sync now**. Later reads run hourly and whenever a watched issue or labelled page changes.

More docs:
- [docs/DETECTION.md](docs/DETECTION.md): how requirements and drift are read, for product managers.
- [docs/SECURITY.md](docs/SECURITY.md): scopes, permissions, data handling, limits.
- [docs/DEMO.md](docs/DEMO.md): demo site setup and the video script.
- [docs/SUBMISSION.md](docs/SUBMISSION.md): Codegeist submission draft and testing instructions.

## Layout

```
manifest.yml                 Forge manifest: jira/confluence global pages, resolver function, storage:app
src/index.ts                 Forge function entries: resolver, sync consumer, hourly schedule, product triggers
src/resolvers/               invoke() handlers: auth check, input validation, error envelope
src/service.ts               backend service (reads/writes via the Store port, sync lifecycle)
src/access.ts                per-viewer filtering (asUser) and display-name lookup
src/ingest/                  Jira + Confluence readers, ADF/storage-format text extraction, SyncEngine
src/triggers.ts              product event handling (one issue/page at a time)
src/storage/                 KVS key schema, KVS adapter, in-memory store for tests
scripts/validate-manifest.cjs  offline manifest check against the Forge JSON schema
static/dashboard/            Custom UI app (React 18 + TypeScript + Vite)
  src/domain/                types, deterministic detection (detect.ts), selectors (impact, graph, health)
  src/domain/operations.ts   state rules shared by the browser and the Forge backend
  src/data/repository.ts     data-access boundary used by the UI
  src/data/contract.ts       resolver names and payload/result types (shared with backend)
  src/data/forge/            ForgeRepository: live data via @forge/bridge invoke()
  src/data/mock/             SAMPLE data + in-browser repository (separate chunk, never loaded inside Atlassian)
  src/components/ui/         design-system primitives (buttons, badges, provenance tags, modal, toasts…)
  src/components/layout/     app shell, navigation, command palette
  src/pages/                 Overview, Drift Monitor, Drift Detail, Context Graph, Impact, AI Resolution, Activity, Settings
  src/styles/                tokens.css (brand tokens) + app.css
docs/ARCHITECTURE.md         Forge architecture, Codegeist constraints, phases
```
