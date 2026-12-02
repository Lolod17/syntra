# SYNTRA demo: site setup and video script

Codegeist asks for a public YouTube video under 5 minutes. This script runs about 4 minutes and shows only real behaviour on a real site. Use a development site, not production data.

## 1. Set up the demo site (about 15 minutes, once)

1. **Deploy and install.**
   ```bash
   npx -y node@24 node_modules/@forge/cli/out/bin/cli.js login
   npx -y node@24 node_modules/@forge/cli/out/bin/cli.js register     # first time only; writes app.id
   npm run build:ui
   npx -y node@24 node_modules/@forge/cli/out/bin/cli.js deploy
   npx -y node@24 node_modules/@forge/cli/out/bin/cli.js install --product jira
   ```
   Then install for Confluence on the same site:
   ```bash
   npx -y node@24 node_modules/@forge/cli/out/bin/cli.js install --product confluence
   ```
2. **Jira.** Create a project with key **PAY**, then these issues:
   - **PAY-214** "Implement card payment methods in checkout". Description: "Support Visa and Mastercard in the checkout payment step." Status: **In Progress**.
   - **PAY-219** "Payment method selector UI". Description: "Selector shows the two supported card brands." Link: **is blocked by PAY-214**.
3. **Confluence.** Create a page called **"Checkout Payments PRD"** with the label `syntra-requirements` and this body:

   > **Supported payment methods**
   > - Visa
   > - Mastercard
   > - PayPal
   >
   > Tracked in PAY-214 *(insert the Jira issue macro, or type the key)*

   Make "Supported payment methods" a heading.
4. **Optional: decision log.** Create a page called **"DEC-07 Launch wallets"** with the label `syntra-decision` and the text "We will launch PayPal in the first release."
5. **Settings.** Open SYNTRA in Jira, go to **Settings**, then **Sources**. Pick **PAY**, save, and click **Sync now**.

## 2. Video script (target 4:00)

| Time | Show | Say (in short) |
|---|---|---|
| 0:00 | Title card: SYNTRA, "Keep every change in context" | PRDs, decisions and Jira tickets drift apart quietly. SYNTRA catches it. |
| 0:15 | The PRD page, then PAY-214 side by side | The PRD requires PayPal. PAY-214 only covers cards, and it's already in progress. |
| 0:35 | SYNTRA Overview in Jira (Live pill, detection stats) | SYNTRA reads labelled Confluence pages and watched Jira projects. It runs on Atlassian, with no external servers. |
| 0:55 | Drift Monitor, then the critical drift | The drift is found by deterministic rules, tagged **Verified**, with the rule that made it critical. |
| 1:25 | Evidence and sources | Every claim is quoted from the source. People only see what their own Jira and Confluence permissions allow. |
| 1:45 | "Explain with AI" (Forge LLMs) | AI is optional and labelled **AI hypothesis**. It can only use the quoted evidence. |
| 2:10 | Impact Analysis | PAY-219 is blocked by PAY-214, so the selector UI inherits the gap. The risk score is a transparent sum of named factors. |
| 2:35 | AI Resolution: proposal, select changes, approve | Fixes only add things: a new issue, a comment, a page comment. Nothing changes until a person approves, and only what they select. |
| 3:05 | Jira: the new PAY-301, linked, and the comment on PAY-214 | Written as the approver, with their permissions. Each change records its outcome. |
| 3:20 | Back in SYNTRA: the drift resolves, then the activity log | The new issue counts as linked work, so the drift closes itself, and the audit trail shows every step. |
| 3:40 | Rovo chat: "Which critical drifts are open right now?" | The SYNTRA agent answers with verified findings and keeps AI hypotheses separate. |
| 3:55 | End card | SYNTRA: keep every change in context. |

## 3. Tips

- **Wait for the drift to close.** The drift resolves after the "issue created" event and about a minute of debounce. Record the step, then cut.
- **Show permissions if there's time.** Sign in as a user without access to the PAY space: the drift disappears.
- **Keep the sample workspace out of the live demo.** It is useful for UI walkthroughs, but it is always labelled "Sample data", so keep that label visible if you use it.
