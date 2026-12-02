# How SYNTRA Detect reads requirements

SYNTRA Detect is rule-based. It uses no AI, and the same pages and issues always give the same result. Everything it reports is tagged **Verified** and quotes the source. AI explanations come in a later phase. They are tagged **AI hypothesis** and are never needed for a drift to exist.

AI explanations (Forge LLMs) are optional: they are tagged **AI hypothesis**, may only use the evidence the drift already quotes, and are dropped when the drift changes.

This page is for product managers. It explains what SYNTRA counts as a requirement and how a drift is decided.

## 1. What SYNTRA reads

- **Confluence pages with the requirements label.** The default label is `syntra-requirements`. You can change it in Settings → Sources.
- **Confluence pages with the decision label.** The default label is `syntra-decision`.
- **Issues in the Jira projects you watch.** SYNTRA reads the summary, the description and the labels.

## 2. What counts as a requirement

1. **Headings split the page into sections.** Any content above the first heading forms a section named after the page.
2. **A section is a requirement when it has at least one scope item.** A section of prose only is skipped.
3. **Scope items** can be any of these:
   - short bullet or numbered list items
   - task-list items
   - cells in the first column of a table (header cells are skipped)

   "Short" depends on the sensitivity setting:

   | Sensitivity | Maximum words per item | Share of an item's words that must appear in Jira |
   |---|---|---|
   | Conservative | 4 | 50% |
   | Balanced (default) | 6 | 75% |
   | Aggressive | 10 | 100% |

4. **Comma lists are split.** "Visa, Mastercard and PayPal" becomes three items, as long as each part is three words or fewer.
5. **Lead-in labels are dropped.** "Supported methods: Visa, Mastercard" yields the items after the colon.
6. **Requirement IDs.** Start a heading with an ID such as `REQ-12`, `FR-3`, `NFR-1` or `R7` and SYNTRA keeps that ID. Otherwise SYNTRA builds an ID from the page and the heading text, so it does not change when you reorder sections.

## 3. How a requirement is linked to Jira work

SYNTRA tries each of these in order and uses the first that finds work:

1. **Section.** Jira issues linked inside the section, through a Jira macro, a link or a plain issue key.
2. **Page.** If the section links no issues, the issues linked anywhere on the page. The drift text says "linked on the page, not in this section".
3. **Issue.** If the page links no issues and the heading has an explicit ID, any watched issue whose text cites that ID (for example "Implements REQ-12").

A requirement with no linked work is shown as **without Jira work** (untracked). Nothing is compared for it, and it does not count towards the alignment percentage.

## 4. When it is drift

SYNTRA checks each item against the summaries and descriptions of the linked issues. Two kinds of normalisation apply:

- Plurals are folded, and so is filler such as "support" or "must".
- A few common aliases are folded: "Master Card" and Mastercard, "Pay Pal" and PayPal, 2FA/MFA, and "sign in"/"log in".

A requirement is **drifting** when one or more of its items are not found in the linked work.

## 5. Severity

| Severity | Rule |
|---|---|
| **Critical** | The linked work is already In Progress, In Review or Done, or a decision page names a missing item. |
| **Warning** | Items are missing, but the linked work has not started yet. |
| **Info** | The work is linked only at page level, and none of the items appear in it. The link may simply be too broad. |

Every drift lists the rule that set its severity.

## 6. Lifecycle

There is one drift per requirement, and its ID stays the same across runs.

| Situation | What happens |
|---|---|
| New mismatch | The drift opens and the Activity log records it. |
| Still mismatched | The status you set is kept, and the content is refreshed. |
| Dismissed, and the same items are still missing | The drift stays dismissed. |
| Dismissed, and different items are now missing | The drift reopens. |
| Every item is now covered | SYNTRA resolves the drift. |
| The page or the linked work leaves SYNTRA's sources | SYNTRA resolves the drift. |

## 7. When detection runs

- **After every full sync.** This includes Sync now, the hourly run, and any change to Sources.
- **About a minute after an issue or page changes.** A burst of edits leads to a single run.

## 8. Who sees what

People only see a drift when they can browse its Jira project **and** view the requirement page's space. Evidence from other projects or spaces that the viewer can't see is removed.

## Worked example

The PRD section "Supported payment methods" lists Visa, Mastercard and PayPal, and links PAY-214. PAY-214 says "Support Visa and Mastercard." and is In Progress.

SYNTRA reports a **critical** drift:

- **Finding:** "Not found: PayPal".
- **Rule:** "Linked work is already in progress: PAY-214 (In Progress)".
- **Evidence:** the PRD section and the PAY-214 description, both quoted.
