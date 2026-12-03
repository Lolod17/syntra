# SYNTRA Privacy Policy

Last updated: 3 December 2026

SYNTRA ("the app") is an Atlassian Forge app for Jira and Confluence. It is provided by Lolod17, an independent developer ("we"). This policy explains what data the app handles, where that data lives, and how it is removed.

## Summary

- SYNTRA runs entirely on Atlassian's Forge platform. It sends no data to servers we operate or to any third party.
- It stores Atlassian account IDs but not names or email addresses. Names are looked up each time someone views the app and are never saved.
- It stores copies of text from the Jira issues and Confluence pages in scope, because it needs them to detect drift.
- When the app is uninstalled, Forge deletes everything the app stored.

## Where data is processed and stored

- **Hosting.** All processing happens in Forge functions hosted by Atlassian. The app declares no external network access (egress), so it cannot send data off the Atlassian platform.
- **Storage.** Data is held in Forge's key-value storage for your site's installation. Atlassian hosts this storage under its own terms and policies.
- **AI.** Optional AI explanations use Forge LLMs, which run on Atlassian's platform. AI explanations can be turned off in SYNTRA's settings.
- **Our access.** We do not operate servers that receive your data, and we cannot read your installation's storage.

## What data the app reads

SYNTRA reads only what its granted scopes allow, and only within the scope set in SYNTRA's settings:

- **Jira:** issues in the projects you choose to watch, including summary, description, status, type, priority, components, labels, due date, issue links and assignee account ID.
- **Confluence:** pages that carry the labels you configure (by default `syntra-requirements` and `syntra-decision`), including title, body, version and author account ID.
- **Display names:** fetched with the viewing user's own permissions each time the app is opened. They are not stored.

## What data the app stores

- **Account IDs.** These are Atlassian account IDs for issue assignees, page authors, decision owners, activity log actors and people who approve or reject proposals. No names, emails or avatars are stored.
- **Content copies.** Text from in-scope issues and pages is kept so that drift can be detected. Page text is capped at 50,000 characters. A copy is removed when its issue or page leaves SYNTRA's scope.
- **Findings.** Drift records, the quoted evidence behind them, proposed resolutions, decisions and AI explanations. AI explanations are always labelled as hypotheses.
- **Notes.** Text that users type into SYNTRA, such as notes on a decision.
- **Activity log.** The most recent 300 events are kept. Older events are deleted automatically.
- **Settings.** Watched projects, labels and detection preferences.

## How data is used

The data is used only to provide SYNTRA's features:

- detecting where Jira work differs from Confluence requirements;
- showing evidence for each finding;
- proposing changes;
- applying the changes a person approves;
- answering questions in Rovo.

We do not sell the data, use it for advertising, or use it to train models.

## Permissions and visibility

- Only licensed users of your site can open SYNTRA.
- Every view is filtered to the Jira projects and Confluence spaces that the viewing user can see.
- Changes that SYNTRA makes in Jira or Confluence (a new issue, an issue link or a comment) are made only after a person approves them. They are made as that person and with that person's permissions.
- SYNTRA never edits or deletes existing content.

## App logs

SYNTRA writes short operational logs to Atlassian's Forge logging service. They record:

- when background jobs start and finish;
- errors such as failed API calls, including the HTTP status and the API path, which can contain an issue key or page ID;
- drift keys when an AI explanation is skipped.

The logs do not contain names, email addresses or page or issue text. We use them only to troubleshoot the app, and Atlassian keeps them under its own retention rules. Site admins can turn off the vendor's access to these logs, or view and download them, at admin.atlassian.com.

## Personal data reporting and closed accounts

Once a day, SYNTRA reports the account IDs it stores to Atlassian's personal data reporting API. If Atlassian reports that an account has been closed, SYNTRA removes that ID from every record, and the record is then attributed to "Atlassian user".

## Retention and deletion

- Data is kept while the app is installed. Copied text is kept only while its source remains in SYNTRA's scope.
- Uninstalling SYNTRA deletes all data it stored for that site.
- Content in Jira and Confluence itself, including issues or comments that SYNTRA created after approval, belongs to your site. It is not removed when SYNTRA is uninstalled.

## Your choices

- SYNTRA's settings control which projects and labels it reads, and whether AI explanations are on. Any licensed user who can open SYNTRA can change them, and each change is recorded in the activity log. A user can add only projects they can browse in Jira.
- Site admins can uninstall the app at any time.
- For other requests about personal data, contact us at the address below. Most personal data in SYNTRA is controlled by your site and is removed by Atlassian's account-closure process.

## Changes

We will update this page when the app's data handling changes and revise the date at the top.

## Contact

Open an issue at https://github.com/Lolod17/syntra/issues.
