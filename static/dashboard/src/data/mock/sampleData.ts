/**
 * SAMPLE DATA — NOT PRODUCTION DATA.
 *
 * A fictional organisation ("Halcyon") used for Phase 1 UI development and
 * demos. Every snapshot built from this file carries `dataMode: 'sample'`,
 * and the UI shows a persistent "Sample data" indicator while it is active.
 * Source refs have no `url`, so nothing here pretends to link to a real
 * Jira or Confluence site.
 *
 * The "verified" evidence below is only verified relative to this sample
 * corpus; the AI explanations are hand-written placeholders that illustrate
 * what Phase 5 (Rovo / Forge LLM) output will look like.
 */
import type {
  ActivityEvent,
  ConfluencePage,
  Decision,
  Drift,
  JiraIssue,
  Person,
  Project,
  Requirement,
  Resolution,
  Snapshot,
  SourceRef,
  Team,
} from '../../domain/types';

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const daysAgo = (d: number) => ago(d * 24);

const currentUser: Person = { id: 'u-amara', name: 'Amara Diallo', initials: 'AD', role: 'Engineering Manager' };

const projects: Project[] = [
  { key: 'PAY', name: 'Payments', space: 'PAYDOCS' },
  { key: 'ONB', name: 'Onboarding', space: 'GROWTH' },
  { key: 'MOB', name: 'Mobile App', space: 'MOBILE' },
  { key: 'PLAT', name: 'Platform', space: 'PLATFORM' },
];

const teams: Team[] = [
  { id: 't-paycore', name: 'Payments Core', lead: 'Daniel Okafor' },
  { id: 't-checkout', name: 'Checkout Experience', lead: 'Priya Raman' },
  { id: 't-identity', name: 'Identity', lead: 'Lucas Meyer' },
  { id: 't-mobile', name: 'Mobile', lead: 'Sofia Alvarez' },
  { id: 't-infra', name: 'Platform Infra', lead: 'Ken Watanabe' },
  { id: 't-qa', name: 'Quality Engineering', lead: 'Hana Kowalski' },
  { id: 't-compliance', name: 'Compliance', lead: 'Omar Haddad' },
];

const issues: JiraIssue[] = [
  { key: 'PAY-201', summary: 'EU checkout launch', type: 'Epic', status: 'In Progress', priority: 'Highest', assignee: 'Maya Chen', team: 'Payments Core', dependsOn: [], dueDate: daysAgo(-24) },
  { key: 'PAY-214', summary: 'Implement card payment methods in checkout', type: 'Story', status: 'In Progress', priority: 'High', assignee: 'Daniel Okafor', team: 'Payments Core', sprint: 'PAY Sprint 31', storyPoints: 8, dependsOn: ['PAY-231'] },
  { key: 'PAY-219', summary: 'Payment method selector UI', type: 'Story', status: 'In Review', priority: 'High', assignee: 'Priya Raman', team: 'Checkout Experience', sprint: 'PAY Sprint 31', storyPoints: 5, dependsOn: ['PAY-214'] },
  { key: 'PAY-231', summary: 'Payment provider SDK integration', type: 'Task', status: 'In Progress', priority: 'High', assignee: 'Daniel Okafor', team: 'Payments Core', sprint: 'PAY Sprint 31', storyPoints: 5, dependsOn: [] },
  { key: 'PAY-240', summary: 'E2E checkout regression suite', type: 'Task', status: 'To Do', priority: 'Medium', assignee: 'Hana Kowalski', team: 'Quality Engineering', sprint: 'PAY Sprint 32', storyPoints: 3, dependsOn: ['PAY-214', 'PAY-219'] },
  { key: 'PAY-188', summary: 'Refund processing service', type: 'Story', status: 'In Progress', priority: 'High', assignee: 'Rafael Costa', team: 'Payments Core', sprint: 'PAY Sprint 31', storyPoints: 8, dependsOn: [] },
  { key: 'PAY-192', summary: 'Customer refund status emails', type: 'Task', status: 'To Do', priority: 'Medium', assignee: 'Priya Raman', team: 'Checkout Experience', sprint: 'PAY Sprint 32', storyPoints: 2, dependsOn: ['PAY-188'] },
  { key: 'PAY-160', summary: 'Multi-currency pricing', type: 'Story', status: 'Done', priority: 'Medium', assignee: 'Rafael Costa', team: 'Payments Core', storyPoints: 5, dependsOn: [] },
  { key: 'MOB-118', summary: 'Mobile checkout parity with web', type: 'Story', status: 'To Do', priority: 'High', assignee: 'Sofia Alvarez', team: 'Mobile', sprint: 'MOB Sprint 19', storyPoints: 8, dependsOn: ['PAY-214'] },
  { key: 'MOB-102', summary: 'Offline draft orders', type: 'Story', status: 'In Progress', priority: 'Medium', assignee: 'Jonas Berg', team: 'Mobile', sprint: 'MOB Sprint 19', storyPoints: 8, dependsOn: [] },
  { key: 'MOB-109', summary: 'Background sync scheduler', type: 'Task', status: 'Done', priority: 'Medium', assignee: 'Jonas Berg', team: 'Mobile', storyPoints: 3, dependsOn: [] },
  { key: 'ONB-77', summary: 'Account signup flow v3', type: 'Story', status: 'In Progress', priority: 'High', assignee: 'Lucas Meyer', team: 'Identity', sprint: 'ONB Sprint 12', storyPoints: 8, dependsOn: [] },
  { key: 'ONB-81', summary: 'Signup analytics events', type: 'Task', status: 'To Do', priority: 'Low', assignee: 'Elif Demir', team: 'Identity', sprint: 'ONB Sprint 13', storyPoints: 2, dependsOn: ['ONB-77'] },
  { key: 'ONB-64', summary: 'Social login providers', type: 'Story', status: 'Done', priority: 'Medium', assignee: 'Lucas Meyer', team: 'Identity', storyPoints: 5, dependsOn: [] },
  { key: 'PLAT-412', summary: 'Tenant-level API rate limiting', type: 'Story', status: 'In Review', priority: 'Highest', assignee: 'Ken Watanabe', team: 'Platform Infra', sprint: 'PLAT Sprint 44', storyPoints: 8, dependsOn: [] },
  { key: 'PLAT-415', summary: 'Rate limit dashboards & alerts', type: 'Task', status: 'To Do', priority: 'Medium', assignee: 'Ines Duarte', team: 'Platform Infra', sprint: 'PLAT Sprint 45', storyPoints: 3, dependsOn: ['PLAT-412'] },
  { key: 'PLAT-398', summary: 'Log pipeline retention configuration', type: 'Task', status: 'Done', priority: 'Medium', assignee: 'Ines Duarte', team: 'Platform Infra', storyPoints: 2, dependsOn: [] },
];

const pages: ConfluencePage[] = [
  { id: '98301', title: 'Checkout Payments PRD', space: 'PAYDOCS', version: 14, lastUpdated: ago(3), updatedBy: 'Maya Chen', requirementIds: ['REQ-PAY-01', 'REQ-PAY-02'] },
  { id: '98317', title: 'Payment Provider Strategy — Decision Log', space: 'PAYDOCS', version: 6, lastUpdated: daysAgo(2), updatedBy: 'Maya Chen', requirementIds: [] },
  { id: '98355', title: 'Refund Handling PRD', space: 'PAYDOCS', version: 9, lastUpdated: daysAgo(1), updatedBy: 'Maya Chen', requirementIds: ['REQ-PAY-03'] },
  { id: '98372', title: 'Multi-currency Requirements', space: 'PAYDOCS', version: 4, lastUpdated: daysAgo(19), updatedBy: 'Maya Chen', requirementIds: ['REQ-PAY-04'] },
  { id: '99012', title: 'Onboarding Flow Spec v3', space: 'GROWTH', version: 11, lastUpdated: daysAgo(2), updatedBy: 'Noah Lindqvist', requirementIds: ['REQ-ONB-01', 'REQ-ONB-02', 'REQ-ONB-03'] },
  { id: '99140', title: 'Mobile Offline Mode Requirements', space: 'MOBILE', version: 5, lastUpdated: daysAgo(4), updatedBy: 'Sofia Alvarez', requirementIds: ['REQ-MOB-01', 'REQ-MOB-02'] },
  { id: '99208', title: 'RFC-031: Platform Rate Limiting', space: 'PLATFORM', version: 8, lastUpdated: daysAgo(3), updatedBy: 'Ken Watanabe', requirementIds: ['REQ-PLAT-01'] },
  { id: '99311', title: 'Data Retention Policy', space: 'PLATFORM', version: 3, lastUpdated: daysAgo(6), updatedBy: 'Omar Haddad', requirementIds: ['REQ-PLAT-02', 'REQ-PLAT-03'] },
];

const requirements: Requirement[] = [
  { id: 'REQ-PAY-01', title: 'Supported payment methods', pageId: '98301', status: 'drifting', linkedIssueKeys: ['PAY-214', 'PAY-219'] },
  { id: 'REQ-PAY-02', title: '3-D Secure on card payments', pageId: '98301', status: 'aligned', linkedIssueKeys: ['PAY-231'] },
  { id: 'REQ-PAY-03', title: 'Refund window and methods', pageId: '98355', status: 'drifting', linkedIssueKeys: ['PAY-188'] },
  { id: 'REQ-PAY-04', title: 'Supported currencies', pageId: '98372', status: 'drifting', linkedIssueKeys: ['PAY-160'] },
  { id: 'REQ-ONB-01', title: 'Signup security controls', pageId: '99012', status: 'drifting', linkedIssueKeys: ['ONB-77'] },
  { id: 'REQ-ONB-02', title: 'Social login providers', pageId: '99012', status: 'aligned', linkedIssueKeys: ['ONB-64'] },
  { id: 'REQ-ONB-03', title: 'Signup analytics', pageId: '99012', status: 'aligned', linkedIssueKeys: ['ONB-81'] },
  { id: 'REQ-MOB-01', title: 'Offline draft orders', pageId: '99140', status: 'drifting', linkedIssueKeys: ['MOB-102'] },
  { id: 'REQ-MOB-02', title: 'Background sync', pageId: '99140', status: 'aligned', linkedIssueKeys: ['MOB-109'] },
  { id: 'REQ-PLAT-01', title: 'Per-tenant rate limits', pageId: '99208', status: 'drifting', linkedIssueKeys: ['PLAT-412'] },
  { id: 'REQ-PLAT-02', title: 'Log retention period', pageId: '99311', status: 'drifting', linkedIssueKeys: ['PLAT-398'] },
  { id: 'REQ-PLAT-03', title: 'Encryption at rest', pageId: '99311', status: 'aligned', linkedIssueKeys: ['PLAT-398'] },
  { id: 'REQ-PLAT-04', title: 'Rate limit observability', pageId: '99208', status: 'aligned', linkedIssueKeys: ['PLAT-415'] },
  { id: 'REQ-MOB-03', title: 'Checkout parity', pageId: '99140', status: 'aligned', linkedIssueKeys: ['MOB-118'] },
];

const decisions: Decision[] = [
  { id: 'DEC-07', title: 'Adopt PayPal as secondary provider for EU launch', date: daysAgo(2), owner: 'Maya Chen', pageId: '98317', summary: 'Approved by Payments leadership to increase EU checkout conversion; required for launch, not a fast-follow.' },
  { id: 'DEC-11', title: 'Refund window aligned with EU consumer law', date: daysAgo(1), owner: 'Omar Haddad', pageId: '98355', summary: 'Legal review requires a 30-day refund window for EU customers.' },
  { id: 'DEC-14', title: 'Tenant rate limit set to 600 req/min', date: daysAgo(3), owner: 'Ken Watanabe', pageId: '99208', summary: 'Capacity review of shared clusters; higher tiers handled by plan overrides.' },
  { id: 'DEC-15', title: 'Mandatory 2FA for new accounts', date: daysAgo(2), owner: 'Lucas Meyer', pageId: '99012', summary: 'Security review outcome after Q3 account-takeover incidents.' },
];

const page = (id: string): SourceRef => {
  const p = pages.find((x) => x.id === id)!;
  return { kind: 'confluence', key: p.id, title: p.title, container: p.space, version: `v${p.version}`, lastUpdated: p.lastUpdated, updatedBy: p.updatedBy };
};
const issue = (key: string, updatedHoursAgo = 30): SourceRef => {
  const i = issues.find((x) => x.key === key)!;
  return { kind: 'jira', key: i.key, title: i.summary, container: i.key.split('-')[0], lastUpdated: ago(updatedHoursAgo), updatedBy: i.assignee };
};
const decision = (id: string): SourceRef => {
  const d = decisions.find((x) => x.id === id)!;
  return { kind: 'decision', key: d.id, title: d.title, container: page(d.pageId).container, lastUpdated: d.date, updatedBy: d.owner };
};

const drifts: Drift[] = [
  {
    id: 'd-1042', key: 'DRF-1042', title: 'PayPal required by PRD but missing from implementation scope',
    severity: 'critical', status: 'open', category: 'scope', project: 'PAY', detectedAt: ago(2.6), updatedAt: ago(2.6),
    requirement: { source: page('98301'), statement: 'Checkout must support Visa, Mastercard and PayPal at EU launch.', items: ['Visa', 'Mastercard', 'PayPal'] },
    implementation: { source: issue('PAY-214', 52), statement: 'Implement Visa and Mastercard as payment methods in checkout.', items: ['Visa', 'Mastercard'] },
    explanation: {
      provenance: 'ai_hypothesis', confidence: 0.91, generatedAt: ago(2.5),
      text: 'PRD v14 (edited 3 hours ago) added PayPal to the launch payment methods, referencing decision DEC-07. PAY-214 was last refined before that edit and still scopes only card networks. Because DEC-07 states PayPal is required for launch, this looks like a scope drift rather than an intentional phasing. Downstream, the selector UI (PAY-219) and the E2E suite (PAY-240) inherit the narrower scope.',
    },
    evidence: [
      { id: 'e1', provenance: 'verified', source: page('98301'), excerpt: '“Supported methods at launch: Visa, Mastercard, PayPal.”', note: 'Line added in v14; not present in v13.' },
      { id: 'e2', provenance: 'verified', source: issue('PAY-214', 52), excerpt: '“AC1: User can pay with Visa or Mastercard.”', note: 'Acceptance criteria unchanged since PRD v13.' },
      { id: 'e3', provenance: 'verified', source: decision('DEC-07'), excerpt: '“PayPal is required for launch, not a fast-follow.”', note: 'Decision linked from PRD v14.' },
      { id: 'e4', provenance: 'ai_hypothesis', source: issue('PAY-219', 20), excerpt: '“Selector shows the two supported card brands.”', note: 'Likely inherits the narrower scope; needs owner confirmation.' },
    ],
    impactedIssueKeys: ['PAY-214', 'PAY-219', 'PAY-231', 'PAY-240', 'MOB-118', 'PAY-201'],
    relatedPageIds: ['98301', '98317'], decisionIds: ['DEC-07'], resolutionId: 'r-1042',
  },
  {
    id: 'd-1039', key: 'DRF-1039', title: 'Refund window is 14 days in ticket, 30 days in PRD',
    severity: 'critical', status: 'acknowledged', category: 'acceptance-criteria', project: 'PAY', detectedAt: ago(20), updatedAt: ago(6),
    statusNote: 'Confirming with Legal before changing the service config.',
    requirement: { source: page('98355'), statement: 'Customers can request a refund within 30 days, including partial refunds, back to the original method.', items: ['Refund window: 30 days', 'Partial refunds', 'Refund to original method'] },
    implementation: { source: issue('PAY-188', 40), statement: 'Refunds accepted within 14 days; partial refunds; refund to original method.', items: ['Refund window: 14 days', 'Partial refunds', 'Refund to original method'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.86, generatedAt: ago(19.5), text: 'The PRD changed the refund window to 30 days after DEC-11 (EU consumer law). PAY-188 still encodes 14 days. Shipping 14 days in the EU would likely conflict with the legal decision.' },
    evidence: [
      { id: 'e1', provenance: 'verified', source: page('98355'), excerpt: '“Refund window: 30 days from delivery.”', note: 'Changed from 14 days in v9.' },
      { id: 'e2', provenance: 'verified', source: issue('PAY-188', 40), excerpt: '“REFUND_WINDOW_DAYS = 14”', note: 'Stated in ticket description.' },
      { id: 'e3', provenance: 'verified', source: decision('DEC-11'), excerpt: '“30-day refund window for EU customers.”', note: 'Legal decision.' },
    ],
    impactedIssueKeys: ['PAY-188', 'PAY-192'], relatedPageIds: ['98355'], decisionIds: ['DEC-11'], resolutionId: 'r-1039',
  },
  {
    id: 'd-1033', key: 'DRF-1033', title: 'Rate limit implemented at 1000 req/min; RFC decided 600',
    severity: 'critical', status: 'open', category: 'decision', project: 'PLAT', detectedAt: ago(30), updatedAt: ago(30),
    requirement: { source: page('99208'), statement: 'Each tenant is limited to 600 requests/min with a 20% burst allowance; excess requests receive 429 with Retry-After.', items: ['600 requests/min per tenant', 'Burst allowance 20%', '429 with Retry-After'] },
    implementation: { source: issue('PLAT-412', 26), statement: 'Limit tenants to 1000 requests/min and return 429 with Retry-After.', items: ['1000 requests/min per tenant', '429 with Retry-After'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.78, generatedAt: ago(29.6), text: 'PLAT-412 uses the limit from RFC-031 v6. DEC-14 lowered it to 600 in v8 and introduced a burst allowance, which the ticket omits. The ticket is in review, so the mismatch may ship soon.' },
    evidence: [
      { id: 'e1', provenance: 'verified', source: page('99208'), excerpt: '“Default: 600 req/min per tenant, burst +20%.”', note: 'RFC v8.' },
      { id: 'e2', provenance: 'verified', source: issue('PLAT-412', 26), excerpt: '“limit: 1000/min”', note: 'Ticket description.' },
      { id: 'e3', provenance: 'verified', source: decision('DEC-14'), excerpt: '“Tenant rate limit set to 600 req/min.”', note: 'Decision record.' },
    ],
    impactedIssueKeys: ['PLAT-412', 'PLAT-415'], relatedPageIds: ['99208'], decisionIds: ['DEC-14'], resolutionId: 'r-1033',
  },
  {
    id: 'd-1037', key: 'DRF-1037', title: 'Signup flow omits mandatory 2FA and adds unspecified SMS opt-in',
    severity: 'warning', status: 'open', category: 'scope', project: 'ONB', detectedAt: ago(44), updatedAt: ago(44),
    requirement: { source: page('99012'), statement: 'New accounts must complete email verification and enrol in two-factor authentication; show a password strength meter.', items: ['Email verification', 'Two-factor authentication', 'Password strength meter'] },
    implementation: { source: issue('ONB-77', 60), statement: 'Signup includes email verification, password strength meter and marketing SMS opt-in.', items: ['Email verification', 'Password strength meter', 'SMS marketing opt-in'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.72, generatedAt: ago(43.8), text: '2FA became mandatory with DEC-15 but ONB-77 does not include it. The SMS opt-in is not in the spec; it may come from a separate growth request that was never documented.' },
    evidence: [
      { id: 'e1', provenance: 'verified', source: page('99012'), excerpt: '“2FA enrolment is mandatory before first login.”', note: 'Spec v11.' },
      { id: 'e2', provenance: 'verified', source: issue('ONB-77', 60), excerpt: '“Add SMS marketing opt-in checkbox.”', note: 'Not referenced in the spec.' },
    ],
    impactedIssueKeys: ['ONB-77', 'ONB-81'], relatedPageIds: ['99012'], decisionIds: ['DEC-15'], resolutionId: 'r-1037',
  },
  {
    id: 'd-1035', key: 'DRF-1035', title: 'Offline drafts lack the required conflict resolution UI',
    severity: 'warning', status: 'resolving', category: 'dependency', project: 'MOB', detectedAt: daysAgo(3), updatedAt: ago(10),
    requirement: { source: page('99140'), statement: 'Draft orders are stored locally, synced in the background, and conflicts are resolved by the user.', items: ['Local draft storage', 'Background sync', 'Conflict resolution UI'] },
    implementation: { source: issue('MOB-102', 80), statement: 'Store draft orders locally and sync them in the background.', items: ['Local draft storage', 'Background sync'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.69, generatedAt: daysAgo(3), text: 'Without conflict resolution, concurrent edits on two devices may silently overwrite each other. The requirement treats this as part of the same story.' },
    evidence: [
      { id: 'e1', provenance: 'verified', source: page('99140'), excerpt: '“When a conflict is detected, the user chooses which version to keep.”', note: 'Requirements v5.' },
      { id: 'e2', provenance: 'verified', source: issue('MOB-102', 80), excerpt: '“Out of scope: conflict handling.”', note: 'Ticket description.' },
    ],
    impactedIssueKeys: ['MOB-102', 'MOB-109'], relatedPageIds: ['99140'], decisionIds: [], resolutionId: 'r-1035',
  },
  {
    id: 'd-1030', key: 'DRF-1030', title: 'Log retention configured for 30 days; policy states 90',
    severity: 'warning', status: 'open', category: 'documentation', project: 'PLAT', detectedAt: daysAgo(4), updatedAt: daysAgo(4),
    requirement: { source: page('99311'), statement: 'Application logs are retained for 90 days and encrypted at rest.', items: ['Log retention: 90 days', 'Encrypted at rest'] },
    implementation: { source: issue('PLAT-398', 140), statement: 'Configure log pipeline retention to 30 days, encrypted at rest.', items: ['Log retention: 30 days', 'Encrypted at rest'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.64, generatedAt: daysAgo(4), text: 'Either the policy is outdated or the pipeline was configured below the policy. Compliance ownership suggests the policy is authoritative, but the owner should confirm.' },
    evidence: [
      { id: 'e1', provenance: 'verified', source: page('99311'), excerpt: '“Retain application logs for 90 days.”', note: 'Policy v3.' },
      { id: 'e2', provenance: 'verified', source: issue('PLAT-398', 140), excerpt: '“retention_days: 30”', note: 'Ticket marked Done.' },
    ],
    impactedIssueKeys: ['PLAT-398'], relatedPageIds: ['99311'], decisionIds: [], resolutionId: 'r-1030',
  },
  {
    id: 'd-1026', key: 'DRF-1026', title: 'CHF pricing shipped but not listed in currency requirements',
    severity: 'info', status: 'open', category: 'documentation', project: 'PAY', detectedAt: daysAgo(6), updatedAt: daysAgo(6),
    requirement: { source: page('98372'), statement: 'Prices are shown in EUR, USD and GBP.', items: ['EUR', 'USD', 'GBP'] },
    implementation: { source: issue('PAY-160', 200), statement: 'Support EUR, USD, GBP and CHF pricing.', items: ['EUR', 'USD', 'GBP', 'CHF'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.58, generatedAt: daysAgo(6), text: 'Implementation exceeds the documented scope. Low risk, but documentation should reflect what shipped.' },
    evidence: [{ id: 'e1', provenance: 'verified', source: issue('PAY-160', 200), excerpt: '“Add CHF for Swiss storefront.”', note: 'Not reflected in requirements page.' }],
    impactedIssueKeys: ['PAY-160'], relatedPageIds: ['98372'], decisionIds: [],
  },
  {
    id: 'd-1021', key: 'DRF-1021', title: 'Apple sign-in missing from social login story',
    severity: 'warning', status: 'resolved', category: 'scope', project: 'ONB', detectedAt: daysAgo(11), updatedAt: daysAgo(8),
    statusNote: 'Scope updated in ONB-64 and shipped.',
    requirement: { source: page('99012'), statement: 'Support Google and Apple sign-in.', items: ['Google', 'Apple'] },
    implementation: { source: issue('ONB-64', 200), statement: 'Support Google and Apple sign-in.', items: ['Google', 'Apple'] },
    explanation: { provenance: 'ai_hypothesis', confidence: 0.88, generatedAt: daysAgo(11), text: 'Apple sign-in was required for iOS App Store compliance; the story was updated after detection.' },
    evidence: [{ id: 'e1', provenance: 'verified', source: page('99012'), excerpt: '“Google and Apple sign-in.”', note: 'Spec v9.' }],
    impactedIssueKeys: ['ONB-64'], relatedPageIds: ['99012'], decisionIds: [],
  },
];

const resolutions: Resolution[] = [
  {
    id: 'r-1042', driftId: 'd-1042', status: 'proposed', provenance: 'ai_hypothesis', confidence: 0.88, generatedAt: ago(2.4),
    title: 'Extend PAY-214 to include PayPal and propagate to dependent work',
    rationale: 'DEC-07 makes PayPal a launch requirement, so the implementation should follow the PRD rather than the PRD being rolled back. Updating the story, the selector UI and the regression suite keeps all three aligned in one change set.',
    changes: [
      { id: 'c1', kind: 'jira-update', target: issue('PAY-214', 52), field: 'Acceptance criteria', before: 'AC1: User can pay with Visa or Mastercard.', after: 'AC1: User can pay with Visa, Mastercard or PayPal.\nAC4: PayPal uses the provider SDK flow from PAY-231 (see DEC-07).' },
      { id: 'c2', kind: 'jira-update', target: issue('PAY-219', 20), field: 'Description', before: 'Selector shows the two supported card brands.', after: 'Selector shows Visa, Mastercard and PayPal. PayPal opens the provider redirect.' },
      { id: 'c3', kind: 'jira-update', target: issue('PAY-240', 90), field: 'Description', before: 'Cover card payment happy path and declines.', after: 'Cover card payment happy path and declines, plus PayPal approve, cancel and timeout paths.' },
      { id: 'c4', kind: 'doc-update', target: page('98301'), field: 'Implementation tracking', before: 'Implementation: PAY-214', after: 'Implementation: PAY-214 (cards + PayPal), PAY-219 (selector UI), PAY-240 (tests)' },
    ],
  },
  {
    id: 'r-1039', driftId: 'd-1039', status: 'proposed', provenance: 'ai_hypothesis', confidence: 0.83, generatedAt: ago(19),
    title: 'Set refund window to 30 days in PAY-188 and customer emails',
    rationale: 'The PRD change is backed by a legal decision (DEC-11). Aligning the implementation is lower risk than reverting the document.',
    changes: [
      { id: 'c1', kind: 'jira-update', target: issue('PAY-188', 40), field: 'Description', before: 'REFUND_WINDOW_DAYS = 14', after: 'REFUND_WINDOW_DAYS = 30 (EU, per DEC-11)' },
      { id: 'c2', kind: 'jira-update', target: issue('PAY-192', 60), field: 'Description', before: 'Email copy: “within 14 days”.', after: 'Email copy: “within 30 days”.' },
    ],
  },
  {
    id: 'r-1033', driftId: 'd-1033', status: 'proposed', provenance: 'ai_hypothesis', confidence: 0.76, generatedAt: ago(29),
    title: 'Align PLAT-412 with DEC-14 (600 req/min + 20% burst)',
    rationale: 'The ticket predates RFC v8. The decision record is explicit and owned by the same team lead.',
    changes: [
      { id: 'c1', kind: 'jira-update', target: issue('PLAT-412', 26), field: 'Description', before: 'limit: 1000/min', after: 'limit: 600/min per tenant, burst allowance +20% (DEC-14)' },
      { id: 'c2', kind: 'jira-update', target: issue('PLAT-415', 70), field: 'Description', before: 'Alert at 90% of 1000/min.', after: 'Alert at 90% of 600/min; track burst usage separately.' },
    ],
  },
  {
    id: 'r-1037', driftId: 'd-1037', status: 'proposed', provenance: 'ai_hypothesis', confidence: 0.67, generatedAt: ago(43),
    title: 'Add 2FA enrolment to ONB-77; document or remove SMS opt-in',
    rationale: '2FA is mandated by DEC-15. The SMS opt-in needs a product decision; SYNTRA proposes documenting it as an open question rather than removing it.',
    changes: [
      { id: 'c1', kind: 'jira-update', target: issue('ONB-77', 60), field: 'Acceptance criteria', before: '—', after: 'AC5: User enrols in two-factor authentication before first login (DEC-15).' },
      { id: 'c2', kind: 'doc-update', target: page('99012'), field: 'Open questions', before: '—', after: 'Q: Should signup include a marketing SMS opt-in? (Implemented in ONB-77, not yet specified.)' },
    ],
  },
  {
    id: 'r-1035', driftId: 'd-1035', status: 'approved', provenance: 'ai_hypothesis', confidence: 0.71, generatedAt: daysAgo(3),
    title: 'Create explicit conflict-resolution scope in MOB-102',
    rationale: 'The requirement places conflict handling in the same story; removing the “out of scope” line restores alignment.',
    changes: [{ id: 'c1', kind: 'jira-update', target: issue('MOB-102', 80), field: 'Description', before: 'Out of scope: conflict handling.', after: 'In scope: conflict detection and a “keep mine / keep theirs” prompt.' }],
    approvedChangeIds: ['c1'], decidedAt: ago(10), decidedBy: 'Sofia Alvarez',
  },
  {
    id: 'r-1030', driftId: 'd-1030', status: 'proposed', provenance: 'ai_hypothesis', confidence: 0.55, generatedAt: daysAgo(4),
    title: 'Raise pipeline retention to 90 days to match policy',
    rationale: 'Policy pages owned by Compliance are usually authoritative. Confidence is low because the policy may itself be outdated — confirm with the owner.',
    changes: [{ id: 'c1', kind: 'jira-update', target: issue('PLAT-398', 140), field: 'Description', before: 'retention_days: 30', after: 'retention_days: 90 (Data Retention Policy v3)' }],
  },
];

const activity: ActivityEvent[] = [
  { id: 'a1', at: ago(2.6), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected scope drift between “Checkout Payments PRD” v14 and PAY-214.', driftId: 'd-1042' },
  { id: 'a2', at: ago(2.4), type: 'resolution.proposed', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Proposed 4 changes to resolve DRF-1042.', driftId: 'd-1042', resolutionId: 'r-1042' },
  { id: 'a3', at: ago(3), type: 'scan.completed', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Scan completed after “Checkout Payments PRD” was updated by Maya Chen.' },
  { id: 'a4', at: ago(6), type: 'drift.acknowledged', actor: { name: 'Daniel Okafor', kind: 'user' }, message: 'Acknowledged DRF-1039: “Confirming with Legal before changing the service config.”', driftId: 'd-1039' },
  { id: 'a5', at: ago(10), type: 'resolution.approved', actor: { name: 'Sofia Alvarez', kind: 'user' }, message: 'Approved 1 of 1 changes for DRF-1035.', driftId: 'd-1035', resolutionId: 'r-1035' },
  { id: 'a6', at: ago(20), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected acceptance-criteria drift between “Refund Handling PRD” v9 and PAY-188.', driftId: 'd-1039' },
  { id: 'a7', at: ago(30), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected decision drift: PLAT-412 contradicts DEC-14.', driftId: 'd-1033' },
  { id: 'a8', at: ago(44), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected scope drift between “Onboarding Flow Spec v3” and ONB-77.', driftId: 'd-1037' },
  { id: 'a9', at: daysAgo(3), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected dependency drift in MOB-102.', driftId: 'd-1035' },
  { id: 'a10', at: daysAgo(4), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected documentation drift: retention 30 vs 90 days.', driftId: 'd-1030' },
  { id: 'a11', at: daysAgo(6), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected undocumented scope: CHF pricing in PAY-160.', driftId: 'd-1026' },
  { id: 'a12', at: daysAgo(8), type: 'drift.resolved', actor: { name: 'Lucas Meyer', kind: 'user' }, message: 'Resolved DRF-1021: scope updated in ONB-64 and shipped.', driftId: 'd-1021' },
  { id: 'a13', at: daysAgo(11), type: 'drift.detected', actor: { name: 'SYNTRA', kind: 'syntra' }, message: 'Detected scope drift: Apple sign-in missing from ONB-64.', driftId: 'd-1021' },
];

/** Deterministic 30-day trend so the chart is stable across reloads. */
function buildTrend(): Snapshot['trend'] {
  const out: Snapshot['trend'] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * HOUR);
    const wave = Math.sin(i / 3.1) + Math.cos(i / 5.3);
    out.push({
      date: d.toISOString().slice(0, 10),
      critical: Math.max(0, Math.round(-0.4 + wave * 0.6 + (i < 2 ? 1 : 0))),
      warning: Math.max(0, Math.round(0.4 + wave * 0.8)),
      info: Math.max(0, Math.round(Math.sin(i / 2) * 0.8)),
    });
  }
  return out;
}

export function buildSampleSnapshot(): Snapshot {
  return {
    dataMode: 'sample',
    workspaceName: 'Halcyon',
    currentUser,
    projects,
    teams,
    issues,
    pages,
    requirements,
    decisions,
    drifts,
    resolutions,
    activity: [...activity].sort((a, b) => b.at.localeCompare(a.at)),
    settings: { sensitivity: 'balanced', minConfidence: 0.6, autoScan: true, notifyOnCritical: true, watchedProjects: ['PAY', 'ONB', 'MOB', 'PLAT'], requirementLabel: 'syntra-requirements', decisionLabel: 'syntra-decision', aiExplanations: true },
    trend: buildTrend(),
    lastScanAt: ago(3),
  };
}
