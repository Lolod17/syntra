# Codegeist 2026 submission draft: SYNTRA

> Draft text for the Devpost form. Before submitting, check it against the official rules at https://codegeist2026.devpost.com/rules (the deadline is **Dec 22, 2026, 12:00pm PT**). Fill in the placeholders in `‹…›`.

## Tagline

Keep every change in context: SYNTRA catches the moment Jira work drifts from the requirements and decisions in Confluence, proves it with quotes, and fixes it only with your approval.

## Inspiration

Requirements change in Confluence while tickets keep moving in Jira. Nobody notices that PayPal fell out of scope until QA, or until a customer asks. The information was there, just in two places.

## What it does

- **Detect.** SYNTRA reads Confluence pages labelled `syntra-requirements` and watched Jira projects. It extracts each requirement's scope items with transparent rules and finds items that are missing from the linked work. Each drift carries a severity and the named rule behind it (for example "work already in progress" or "contradicts a decision log"). It is tagged **Verified** and quotes its evidence.
- **Context.** Forge LLMs can add an optional explanation of why the drift may have happened. It is always tagged **AI hypothesis**, limited to the quoted evidence, and dropped when the drift changes.
- **Impact.** SYNTRA shows the affected issues, the dependents that inherit the gap, the teams involved and the decisions contradicted, with a risk score built from named factors.
- **Resolve.** SYNTRA proposes fixes that only add content: a Jira issue for the missing scope, a comment on the work, and a comment on the PRD. A person selects and approves them. SYNTRA writes them **as that person**, records the outcome of each one, and closes the drift once Jira reflects the change.
- **Rovo agent.** Ask "Which critical drifts are open?" or "Does this issue drift from its requirements?" in Rovo chat. The agent uses read-only actions that respect your own permissions.

## How we built it

- **Forge:**
  - Custom UI (React and TypeScript) as a Jira and Confluence global page in one installation;
  - resolvers;
  - product triggers;
  - an hourly scheduled trigger;
  - an async events queue for full syncs (up to 15 minutes);
  - Forge KVS;
  - Forge LLMs (`@forge/llm`, Claude);
  - a Rovo agent with three actions.
- **Runs on Atlassian.** There is no egress and no external server.
- **Deterministic detection.** Detection is a pure function with 80+ backend tests, including the full scenario from sync to auto-resolve. AI is a separate, optional layer.
- **Permission-aware throughout.**
  - Each viewer sees only drifts whose project and requirement space they can access.
  - Writes are made with the approver's own permissions.
  - Approvals are race-safe through an atomic KVS claim.
- **Privacy.** SYNTRA stores account IDs only, resolves names at view time, and runs a daily `reportPersonalData` job that erases closed accounts.

## Challenges

- Keeping AI honest:
  - a grounding check rejects explanations that name issues absent from the evidence;
  - every view separates *verified* from *AI hypothesis*.
- Exactly-once approvals without custom entities: KVS `FAIL_IF_EXISTS` claims plus a TTL apply lock.
- Closing the loop: the issue SYNTRA creates counts as linked work, so drift resolves on real data, not on a flag.

## What's next

- A Jira issue panel and a Confluence byline that show drift where people already work.
- Reading acceptance-criteria fields and comments.
- AI-assisted synonym matching, tagged as a hypothesis.
- A Marketplace listing.

## Built with

Atlassian Forge, Forge KVS, Forge LLMs, Rovo, Jira REST API v3, Confluence REST API v2, React, TypeScript, Vite, Vitest.

## Links

- Video (public YouTube, under 5 minutes): ‹url›
- Installation link (Jira, with Confluence): https://developer.atlassian.com/console/install/46ba417f-c759-4267-b31c-08042222b4e1?signature=AYABeN6G4vhGLe5pUvPemdf2vBYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBkS%2FtwhFuzhP7a8Qwop8YSAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOmxP5C22%2B1MOkvdlwIBEIA7%2F4g2AHeCbwXENVKMX6RV8ldkGdqJvElUXqcj1I3z2%2FczaoMeA3UiAxNQmHAHsBNTWawQpUdPDGl%2BfjIAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGnDJHIVthjkT10D6WsUrFqAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMPQLJxBxUo4j4vLOMAgEQgDtQ3K5EIFXiWvC6bDShhdHpD%2FmEa08glRBl6zk%2FI8g0%2FLXtnO4MgMIhRWANCs99oixJYoizNubK6S%2BRNAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAS%2B0cCd%2Bw0OufYNDjReW4FoAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAydYBRdlyOKB6J14aoCARCAO0YPkt5crKtZHsnkzXziOOt6h09VtZTEPp62k94MyAJKA2lmv4w9t2XD47k42RBnRajIYh20dYeEH%2B0JAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAerIhPX9iBZI8K%2FF%2BvFGtb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL0ckwcnXIUrrQqvK4tYGq96Zkn6evIfJVOk4qgld5McRgY586uaTST%2BcK6eo6CBjfj0OgUlZQiDZXfsPQIsSiihBw%3D&product=jira&product=confluence
- Source: https://github.com/Lolod17/syntra

## Testing instructions for judges

1. Install with the link above on a Jira and Confluence site that has Rovo enabled. Approve the scopes (see `docs/SECURITY.md` for why each is needed).
2. Follow `docs/DEMO.md` section 1, steps 2 to 5 (one PAY project, two issues and one labelled page). This takes about 10 minutes.
3. In Jira, go to **Apps**, then **SYNTRA**. A critical drift "PayPal … missing from PAY-214" appears within about a minute of **Sync now**.
4. Open the drift. Optionally click **Explain with AI**.
5. Open **AI Resolution**, keep the first two changes selected, and click **Approve**. Check PAY-214's comments and the new linked issue.
6. About a minute later, the drift shows as resolved, and **Activity** shows every step.
7. In Rovo chat, pick the **SYNTRA** agent and ask "Which critical drifts are open right now?"

Without a site, run the UI locally with sample data (clearly labelled "Sample data"):
```bash
cd static/dashboard && npm install && npm run dev
```
