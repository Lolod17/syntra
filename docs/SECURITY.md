# SYNTRA: security and data handling

This document was reviewed on 2026-12-02 against the code in this repository. Facts that can only be confirmed on a live site are marked **verify after deploy**.

## Runs on Atlassian

- **No egress.** The manifest declares no `permissions.external`. SYNTRA calls only the Jira and Confluence REST APIs through `@forge/api`, and Forge LLMs through `@forge/llm`. Forge LLMs run on Atlassian's platform.
- **Storage.** Forge KVS is the only storage. Forge deletes it when the app is uninstalled.
- **No secrets.** There are no API keys, tokens or environment variables.

## Scopes

Every scope below is used by the code.

| Scope | Used for | Where |
|---|---|---|
| `storage:app` | Forge KVS | `src/storage/kvsStore.ts` |
| `read:jira-work` | Issue search and reads, project list, issue types, link types | `src/ingest/jira.ts`, `src/resolve/apply.ts` |
| `read:jira-user` | Display names, resolved for each viewer and never stored | `src/ingest/jira.ts` `readDisplayNames` |
| `read:confluence-content.summary` | Confluence page events | `manifest.yml` triggers |
| `search:confluence` | Finding labelled pages (CQL) | `src/ingest/confluence.ts` |
| `read:page:confluence` | Page bodies (v2) | `src/ingest/confluence.ts` |
| `read:space:confluence` | Space keys and per-viewer space visibility (v2) | `src/ingest/confluence.ts`, `src/access.ts` |
| `write:jira-work` | Create an issue, an issue link and a comment, only after a person approves, and as that person | `src/resolve/apply.ts` |
| `write:comment:confluence` | A footer comment on the requirement page, only after approval, as the approver | `src/resolve/apply.ts` |

SYNTRA never edits or deletes Jira or Confluence content. Every write adds something new.

## Who can see what

- **Licensed users only.** Resolvers require a Forge-supplied `accountId` and reject unlicensed accounts (`viewerFrom`). The manifest declares no `unlicensedAccess`.
- **Per-viewer filtering.** Every snapshot is filtered with the viewer's own permissions (`asUser`):
  - drifts are shown only when the viewer can browse the Jira project **and** view the requirement page's space;
  - evidence from projects or spaces the viewer can't see is removed;
  - hidden records are dropped, not masked;
  - actions on hidden drifts answer "not found", so their existence isn't revealed.
- **Rovo actions fail closed.**
  - The caller comes only from the Forge context, never from inputs.
  - If permissions can't be checked, no drift data is returned.
  - **Verify after deploy:** that `asUser()` works inside action functions, and where the action context carries `accountId`.
- **Writes are made as the approver.** Jira and Confluence enforce that person's permissions and record them as the author.

## Input handling

- **IDs.** Every ID from the browser is checked against `^[A-Za-z0-9._-]{1,120}$` before it is used in a storage key (`assertId`).
- **Settings.** Settings patches are whitelisted and type-checked (`sanitiseSettingsPatch`):
  - labels must match the Confluence label format;
  - at most 15 watched projects.
- **Notes.** Notes must be text and are capped at a fixed length (`cleanNote`).
- **Rovo action inputs.** Each is checked against a strict pattern (issue key, drift key, project key, severity enum).
- **Error messages.** Resolver errors are shown to users only for domain, key and auth errors. Anything else is logged and replaced with a generic message.

## Content and AI safety

- **Untrusted source text.** Text from Jira and Confluence is fenced in the LLM prompt and marked as data. Anything that could close the fence is stripped.
- **Model replies.** A reply must be JSON, at most 900 characters, and may name only Jira issues found in the evidence. Otherwise it is discarded.
- **Labels.** AI output is always stored and shown as `ai_hypothesis`. Drifts and proposals come from rules (`verified`) and never depend on AI.
- **Cost cap.** At most 100 Forge LLM calls per installation per day, at most 5 automatic explanations per detection run, and none for `info` drifts. Admins can turn AI explanations off.
- **Escaping.** The UI renders all text through React escaping, with no `dangerouslySetInnerHTML`. Confluence comments are HTML-escaped into storage format. Jira text is sent as ADF text nodes.

## Custom UI and CSP

- There are no inline `style` attributes, inline scripts, external fonts, external scripts or `data:` URIs. Phase 7 replaced the select chevron with a CSS-drawn one.
- The Geist and Geist Mono fonts (SIL Open Font License) are bundled into the app's own assets. `assetsInlineLimit: 0` keeps Vite from inlining any asset as a `data:` URI.
- Links to Jira and Confluence open through `router.open` from `@forge/bridge` inside Forge.

## Concurrency and integrity

- **One decision per resolution.** The first reviewer to create `claim:decision:{id}` (KVS `keyPolicy: 'FAIL_IF_EXISTS'`) decides it. Input is validated first, so a bad request doesn't use up the claim.
- **Apply lock.** Applying holds a 120-second TTL lock, so a retry can't run alongside it.
- **Decision first.** The decision is saved before anything is written to Jira or Confluence. Each change records its own result.

## Personal data

- **What is stored.** Only Atlassian account IDs: assignee, page author, decision owner, activity actor and approver. Names are fetched for each viewer and never stored.
- **Daily report.** Once a day, the hourly schedule queues a job that reports every stored ID with `privacy.reportPersonalData`. For accounts reported as closed, the ID is erased from every record, and the record is attributed to "Atlassian user" (`src/privacy.ts`).
- **Free-form text.** Text copied from issues and pages for detection (`content:*` keys) is kept only while the source is in SYNTRA's scope. It is pruned when an issue or page leaves scope.

## Limits respected

| Limit | How SYNTRA stays inside it |
|---|---|
| Resolver runtime: 25 s | Writes are a handful of sequential REST calls. Full reads run on the queue. |
| Queue consumer: up to 900 s | Full sync, detection, auto-explain and the privacy report run there (`timeoutSeconds: 900`). |
| Invoke response: 5 MB | The snapshot sends only issues linked to requirements or drifts, plus one hop of dependencies. |
| KVS transaction: 25 operations | Writes are split into chunks of 25 (`writeAll`). |
| KVS value: 240 KiB | Page text is capped at 50,000 characters, and each record has its own key. |
| KVS query page | Tries 100 per page (documented maximum) and falls back to 20 if rejected. At most 5,000 items per prefix. |

## Not done yet

- `forge lint` and `forge deploy` need the developer's own `forge login`.
- Live checks on a site:
  - Rovo `asUser`;
  - the KVS error raised for `FAIL_IF_EXISTS` (the code confirms by re-reading the key);
  - creating an issue in a project with extra required fields.
