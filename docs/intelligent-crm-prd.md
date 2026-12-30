# Intelligent CRM — product requirements document

**Status:** product specification / implementation roadmap  
**Product area:** CRM, company intelligence, client relationship context  
**Repository:** `jtrtdhrst/nocobase-crm`  
**Parent specification:** [`crm-prd.md`](./crm-prd.md)  
**Last reviewed:** 2026-12-18

## 1. Product intent

Turn the CRM from a system that only stores company and client records into a
system that helps a user make better decisions about a client, prospect or
matter.

The CRM should assemble relevant, traceable information from existing CRM
records and legitimate external sources, identify material changes and risks,
and present the evidence in the context of the company or client. It must not
become a generic BI dashboard, a second company database or an opaque AI
scoring system.

**Primary outcome:** less manual research before accepting, qualifying or
servicing a client, with fewer decisions made using stale or incomplete data.

### Product principles

1. **Evidence before conclusions.** Every external fact and generated insight
   must show its source, observation date and freshness.
2. **Reuse the current domain model.** Extend `crmCompanies`,
   `crmCompanySourceSyncs`, `crmCompanyFinancialSnapshots`,
   `crmCompanyProcurementEvents` and Customer 360. Do not create a parallel
   company/client entity.
3. **No fake completeness.** Missing provider access or unavailable data must
   be displayed as unavailable, never inferred as a negative fact.
4. **Human decision remains authoritative.** The system may flag, summarize
   and recommend verification; it must not accept a client, reject a matter,
   make a legal determination or change a legal deadline automatically.
5. **Privacy by default.** Personal and confidential data must not be sent to
   business AI models unless an explicit, reviewed policy permits the exact
   field and purpose.
6. **Actionable signal, not notification noise.** Show only changes that can
   alter a business or legal decision. Do not notify on every field or status
   update.
7. **Polish-first UX.** User-facing labels, explanations, dates and formats are
   Polish. Technical identifiers remain camelCase.

## 2. Users and decisions supported

| User | Decision the CRM should support |
| --- | --- |
| Sales / intake | Is this prospect a real, active business and is the opportunity worth pursuing? |
| Client relationship owner | What materially changed at this company since the last review? |
| Lawyer / matter owner | What verified company context is relevant to the client or matter? |
| Administrator | Are source integrations healthy, current and within access policy? |

The product is not intended to replace legal research, financial due diligence,
KYC/AML systems, credit scoring or professional judgment.

## 3. Current implementation baseline

This section distinguishes repository evidence from planned work. A model or
endpoint existing in the code does not mean that all external data providers
are connected or that scheduled synchronization is operational.

### Implemented in the repository

- Company profile fields exist for registry-style data:
  `legalName`, `tradingName`, `businessStatus`, `businessStartDate`,
  `businessEndDate`, `primaryPkdCode`, `pkdCodes` and
  `activityAddresses`.
- The data model includes:
  - `crmCompanySourceSyncs` — source synchronization state;
  - `crmCompanyFinancialSnapshots` — financial history in integer minor
    currency units;
  - `crmCompanyProcurementEvents` — procurement notices by company and role.
- `GET /api/crmCompanies/:id/intelligence` returns the three intelligence
  collections after checking the caller's `crm.companies/view` authorization.
  The child collections are not exposed through generic CRUD.
- Tests cover company profile persistence, uniqueness of source-sync and
  procurement records, integer financial values, authorized reads and
  rejection of foreign-company reads.
- Customer 360 aggregates existing CRM relationships, opportunities, leads,
  tasks, matters, notes, attachments and timeline links.
- The repository documents and tests an AI Data Privacy Guard. Its policy
  boundary must be reused for all future AI functionality.

### Existing capability that must not be rebuilt

- NIP validation and the existing VAT/registry lookup flow.
- Company profile and intelligence persistence models.
- The company intelligence read endpoint and its company-level authorization.
- Customer 360 and its existing CRM relationship aggregation.
- AI field-disclosure controls and audit behavior described in
  [`ai-data-privacy-guard.md`](./ai-data-privacy-guard.md).

### Not established by the current baseline

The existence of a source enum, table or profile field is not proof of a working
provider integration. Before implementation, verify actual adapters, credentials,
rate limits, scheduled jobs, retry behavior and production coverage for CEIDG,
KRS, REGON, CRBR, RDF, TED and BZP. Do not mark a provider as integrated until
an end-to-end test proves that real provider data is fetched, normalized,
persisted and displayed.

## 4. Scope and priorities

### P0 — trustworthy company data foundation

**Goal:** make the existing intelligence model useful with real, traceable,
maintainable data.

Requirements:

- Audit every currently configured provider and record its actual state:
  implemented, stubbed, unavailable, credentials missing or not started.
- Implement only providers with a documented, lawful and operational access
  path. Do not invent public APIs or assume bulk access.
- Normalize provider results into the existing company profile and history
  collections. Do not store full raw responses, access tokens or unnecessary
  personal data.
- Record source, external record identifier where available, retrieval time,
  source-reported update time where available, result status and a stable
  technical error code.
- Track field-level provenance for externally populated company profile values:
  source, observed/fetched time and whether a user has manually overridden the
  value. A later sync must not silently overwrite a manual correction.
- Make synchronization idempotent. Re-fetching an unchanged source record must
  not create duplicate history or duplicate procurement events.
- Use bounded retries, provider-specific rate limits, timeouts and backoff.
  One provider failing must not prevent other sources or normal CRM usage.
- Expose freshness and failure state in the company profile. Clearly separate
  “no data found” from “source unavailable” and “not checked”.
- Provide an explicit manual refresh action subject to authorization and
  provider rate limits. Background refresh policy must be configurable and
  must not cause uncontrolled provider calls.

**Acceptance criteria:**

- For each provider shown as active, an integration test uses a deterministic
  provider fixture and proves fetch → normalization → persistence → display.
- Repeating the same fetch does not create duplicates.
- A provider timeout or invalid response leaves existing verified data intact
  and records a safe error state.
- A manual field override survives a later synchronization.
- The UI displays source and freshness for every external data section.
- No secrets or raw provider payloads appear in database records, logs, audit
  entries or AI context.

### P1 — decision-oriented company intelligence

**Goal:** convert verified source data into a concise company briefing.

The company profile should present these sections when data is available:

1. **Identity and status:** legal/trading name, identifiers, legal form,
   operating status, dates and PKD.
2. **Financial history:** available annual values and year-over-year changes.
   Missing years must remain missing; do not interpolate or invent values.
3. **Public procurement:** relevant notices/contracts, company role, buyer or
   contracting entity, value, dates and source link.
4. **Recent changes:** material changes since the previous successful
   synchronization, grouped by source and date.
5. **Data quality:** stale, conflicting, unavailable or manually overridden
   fields requiring verification.

The briefing may contain deterministic summaries such as “revenue decreased
year over year” only when both comparable values exist and use the same
currency and accounting basis. It must show the period and underlying values.
Do not collapse different financial measures into one unexplained score.

**Acceptance criteria:**

- Every displayed metric can be traced to a stored source record.
- Comparisons are omitted when periods, currencies or accounting bases are
  incompatible.
- The user can open the underlying source record or official notice.
- The briefing distinguishes facts, calculated comparisons and system
  warnings.
- No single opaque “company health” score is introduced.

### P2 — explainable risk and relationship signals

**Goal:** surface a small number of material facts that warrant human review.

Candidate signals:

- registry status indicates suspension, closure or another material status;
- financial statements show a material deterioration across comparable
  reporting periods;
- procurement records show a newly awarded contract or a material change in
  the company's public-contract activity;
- data sources disagree on a core company attribute;
- critical company information is stale or could not be refreshed.

Requirements:

- Every signal has a rule identifier, severity, explanation, evidence links,
  source timestamps and first/last observed timestamps.
- Rules are deterministic and versioned. A rule change must not silently
  rewrite the historical reason why an earlier signal was raised.
- Signals are advisory. A user can mark a signal reviewed, add a note and
  record the resulting decision; the original evidence remains immutable.
- Avoid false precision. If the evidence is weak or incomplete, show
  “requires verification” rather than a numeric probability.
- Do not automatically create legal deadlines, reject clients or change
  matter/opportunity lifecycle.
- Notifications are reserved for configured high-severity signals that need
  timely action. Routine data refreshes remain visible in the profile only.

**Acceptance criteria:**

- Each signal can be reproduced from its rule version and evidence.
- A user can inspect why it was raised and mark it reviewed without deleting
  its history.
- Incomplete or stale source data cannot produce a definitive risk statement.
- Tests cover positive, negative, stale-data and conflicting-source cases.

### P3 — conflict-of-interest screening

**Goal:** help authorized staff identify possible links between parties before
accepting or expanding a matter.

This is a separate, high-sensitivity capability and must not be implemented
as a casual extension of public company enrichment.

Requirements:

- Define the exact searchable party types and relationship types before
  implementation. Distinguish a confirmed legal/ownership relationship from
  a name match or an unverified association.
- Use stable identifiers where lawful and available; never treat matching
  names alone as proof that two people are the same person.
- Keep sensitive personal identifiers and beneficial-owner details in the
  existing protected/encrypted data boundary (Vault), not in ordinary
  company profile fields or AI-readable context.
- Apply matter-level and role-level authorization before showing a match.
  A user must not learn about a restricted client or matter from a conflict
  result.
- Return “possible match” with evidence and confidence rationale. A human
  reviewer must confirm or dismiss it and record the reason.
- Keep an auditable screening event without copying sensitive source values
  into logs.
- Do not make an automated accept/reject decision.

**Acceptance criteria:**

- Tests prove that unauthorized users cannot infer the existence of restricted
  clients, contacts or matters through search results, counts, timing or errors.
- Name-only matches are never presented as confirmed identity.
- Sensitive values are encrypted at rest and omitted from AI payloads unless
  an explicit approved policy allows them for a narrowly defined purpose.
- Every screening result has a review state and evidence trail.

### P4 — AI-assisted briefing (only after P0–P2)

**Goal:** allow staff to ask questions about the CRM context without exposing
confidential data or presenting generated content as verified fact.

Requirements:

- AI may summarize only data the current user is authorized to access and
  which the AI Data Privacy Guard explicitly permits.
- Apply redaction/omission server-side before data reaches the model. Do not
  rely on prompt instructions to protect data.
- Do not send PESEL, personal identity documents, private contact details,
  confidential matter narratives, privileged legal content or Vault values to
  the model by default.
- Each generated statement must link to the CRM record or source evidence
  used. If evidence is insufficient, the model must say so.
- AI output is advisory and must never directly write to company facts,
  legal deadlines, conflict decisions or matter status.
- Any proposed CRM mutation requires a separate user confirmation and normal
  authorization/idempotency checks.
- AI reads and actions must be audited without logging protected business
  values.

**Acceptance criteria:**

- An AI response cannot access a field omitted by the privacy policy, even if
  the user asks for it explicitly.
- AI summaries cite their underlying CRM/source records.
- Hallucinated or unsupported facts are clearly rejected by tests built from
  synthetic fixtures.
- AI cannot execute a write without an explicit confirmation flow.

## 5. UX requirements

- Intelligence belongs in the existing company profile and Customer 360
  context. Do not add a separate top-level “Intelligence” module unless a
  validated workflow proves that a dedicated workspace is necessary.
- The first screen must answer: what is known, what changed, what needs review,
  and how fresh the information is.
- Use compact sections with progressive disclosure for financial history,
  procurement events and source details.
- Every external fact shows source and date. A source link opens the original
  provider record or notice when a stable public URL exists.
- Show explicit states: not checked, synchronizing, current, stale, unavailable,
  failed and no records found.
- Avoid decorative dashboards, vanity metrics, generic activity scores and
  alerts for routine changes.
- Keep the interface consistent with `docs/design-system.md` and Polish UI
  conventions.

## 6. Data, security and operational requirements

- Reuse the current CRM authorization model. Access to an intelligence panel
  must never bypass authorization to its parent company/client record.
- External intelligence collections remain unavailable through generic CRUD
  unless a separately reviewed use case requires it.
- Validate and normalize all provider data at the server boundary.
- Store monetary amounts as integer minor units with an explicit ISO currency.
- Store dates with a defined timezone/period meaning; do not treat a reporting
  year as an arbitrary timestamp.
- Preserve provenance and history. Never silently replace a human correction
  with external data.
- Secrets belong in runtime secret configuration, not repository files,
  database business records or logs.
- Apply provider terms, licensing, retention limits and rate limits. Before
  selecting a source, document whether the intended use and caching are
  permitted.
- AI privacy policy is deny-by-default for unclassified fields. This PRD does
  not weaken the existing AI Data Privacy Guard.
- Any new collection requires migrations, authorization definitions, retention
  rules, tests and documentation before being considered complete.

## 7. Data model direction

Prefer the existing collections and extend only when a concrete requirement
cannot be represented safely:

| Existing collection | Intended responsibility |
| --- | --- |
| `crmCompanies` | Current company identity and normalized registry profile |
| `crmCompanySourceSyncs` | Per-company/source synchronization health and freshness |
| `crmCompanyFinancialSnapshots` | Immutable or versioned annual financial facts |
| `crmCompanyProcurementEvents` | Deduplicated procurement notices and company roles |
| Customer 360 resources | Existing CRM relationships and timeline context |

Potential additions, only when needed by an approved implementation:

- field-level provenance/override metadata if the current schema does not
  represent it completely;
- a versioned `crmCompanySignals` collection for explainable, reviewable
  signals;
- a conflict-screening event/result model with strict record-level access.

Do not create a generic graph database, a second company table, a duplicate
financial store or a new AI orchestration layer for this roadmap.

## 8. Delivery sequence and definition of done

Implement in this order:

1. **Audit:** map every provider, adapter, credential, job, endpoint, UI section
   and test to a real capability. Publish the matrix before coding integrations.
2. **P0:** finish provider adapters, provenance, idempotency, freshness and
   failure handling using existing models.
3. **P1:** build the company briefing from verified existing data.
4. **P2:** add a small set of deterministic, explainable signals.
5. **P3:** only after a privacy and authorization design review, implement
   conflict screening.
6. **P4:** only after the above data is trustworthy, add AI-assisted briefing.

A phase is done only when:

- requirements and edge cases are covered by unit/integration tests;
- authorization and privacy tests cover both allowed and denied access;
- migrations are reversible and retain existing data;
- Playwright covers the primary user flow and failure states;
- typecheck, lint, focused tests and production build pass;
- docs describe actual behavior, not intended or mocked behavior;
- source coverage and known limitations are visible to users.

## 9. Explicit non-goals

- Generic “AI assistant” that can read the entire CRM.
- AI-generated legal advice or autonomous legal decisions.
- Opaque company credit/health scores or unsupported risk probabilities.
- Automatically accepting/rejecting clients or matters.
- Rebuilding company profile, Customer 360, source-sync or privacy-guard
  foundations already present.
- A new top-level dashboard full of metrics without a decision attached.
- Notifications for every synchronization or ordinary field change.
- Scraping sources whose terms or access model do not permit the intended use.
- Sending raw email bodies, PESEL, identity documents or privileged matter
  content to AI models.

## 10. Open implementation questions

These are engineering discovery tasks, not reasons to invent assumptions:

- Which providers are already implemented end to end, and which are only
  represented in schemas or documentation?
- Which official data sources permit automated retrieval, caching and display
  for this deployment?
- Does the current company profile already persist field-level provenance
  across edit sessions, or is the behavior only partially implemented?
- What is the actual refresh mechanism and operational schedule for each
  provider?
- Which company signals are valuable in the real intake/matter workflow, and
  what threshold makes each signal worth showing?
- What exact data model and legal basis will be used for conflict screening?

Resolve these questions with repository inspection, provider documentation and
a concrete workflow review before implementing dependent features.
