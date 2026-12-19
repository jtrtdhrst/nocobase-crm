# CRM — product requirements and system documentation

> Deliverable copy for the CRM Knowledge tab (`/crm/knowledge`). This run had no
> authorized session or API key for the CRM app, so the entry still needs to be
> added to the Knowledge tab from this file.

## Goal

One CRM for legal-client work that serves private persons and organizations
without dummy company records and without duplicated entities: a person is a
contact, an organization is a company, and a client is whichever of them (or
both, linked) the matter is actually for.

## Users and roles

- Administrators manage roles and permissions in System settings
  (Roles and permissions).
- Sales/legal staff work leads, contacts, companies and opportunities within
  the scopes granted to their role. Every write re-checks visibility of each
  referenced record; an invisible record is denied like a missing one.

## Scope

In scope: companies, contacts, leads, opportunities, tasks, activities, time
entries, legal matters, and the unified client-relationship model. Out of
scope: raw email storage (mail intake keeps its source identity in the
mail-source columns; the CRM stores only a minimal intake summary), and any
second data layer or orchestrator for client handling.

## Functional requirements by module

### Companies (`crmCompanies`)

Optional Polish business identifiers: `nip` and `krs` (unique), `regon`
(indexed), and free-text `legalForm`. Identifiers are stored as digits only.

A non-empty NIP must pass Polish checksum validation before a company create or
update can be submitted. The browser validates and normalizes formatted input
(spaces and hyphens) to 10 digits; the server repeats the validation for every
write path and rejects invalid values, so API calls cannot bypass the rule.
Empty NIP remains allowed, and the existing uniqueness constraint remains
authoritative.

Changing a valid NIP in the create/edit form automatically invokes the existing
company registry/VAT lookup and fills only fields actually returned by an
available provider. A lookup failure is non-blocking for a checksum-valid NIP.
Responses for an older NIP must never overwrite the current form state.

Values populated by a NIP lookup carry durable field-level provenance. Removing
the NIP clears the lookup-derived fields and provenance atomically; changing it
removes values derived from the previous NIP before applying the new lookup.
Manual edits and values originating from unrelated sources are preserved.

### Company intelligence (`crmCompanies` profile, source syncs, financial and procurement history)

The company record carries the Polish registry profile in addition to the
existing `nip`/`regon`/`krs`/`legalForm`/VAT fields: `legalName`,
`tradingName`, `businessStatus`, `businessStartDate`, `businessEndDate`,
`primaryPkdCode`, `pkdCodes` and `activityAddresses`. They come from
CEIDG/KRS/REGON adapters; the profile does not duplicate the identifiers.

- `crmCompanySourceSyncs` keeps one row per company and source
  (`companyId`, `source`) with status and timestamps. It stores no raw provider
  responses or tokens, only technical error codes.
- `crmCompanyFinancialSnapshots` keeps the financial history per year. Amounts
  (`revenueMinor`, `netProfitMinor`, ...) are integer minor units (grosze for
  PLN), never floating point.
- `crmCompanyProcurementEvents` keeps TED/BZP notices and contracts with an
  explicit `companyRole` (`buyer`, `supplier`, `winner`, `participant`). The
  same notice may appear once per company and role.
- `GET /api/crmCompanies/:id/intelligence` returns `sourceSyncs`,
  `financialSnapshots` and `procurementEvents` only after the caller passes
  the `crm.companies` view policy for that company; an unknown or foreign
  company answers 404. The three collections are not exposed through generic
  CRUD.

### Contacts (`crmContacts`)

`companyId` is optional. A contact without a company is a private person
client; with one, it is that organization's person.

### Client relationships (`crmClientRelationships`)

One row links a lead or an opportunity to a contact and/or company with a
`partyRole` of `client`, `other_party`, or `representative`, distinguishing the
client from other parties. Lead create/update and opportunity create/convert
maintain the `client` row; other parties are registered through
`POST /crmClientRelationships/create`. The legacy `companyId`/`contactId`
columns stay authoritative for the client link the forms use — relationships
mirror and extend them.

### Leads (`crmLeads`)

- Intake record: `intakeSource` (manual, email, phone, website, referral,
  other), a short `intakeSummary`, and `requestedOutcome`. Raw message bodies
  are never copied into the CRM.
- `prospectStatus` (`new`, `contacted`, `qualified`, `converted`,
  `disqualified`) is the lead's own lifecycle, independent of the opportunity
  pipeline stage. Converting sets it to `converted`; a converted lead keeps it.
- Conversion requires a contact or a company. It creates the opportunity,
  claims the lead with a conditional update in the same transaction (a losing
  concurrent conversion rolls its opportunity back), and copies the client
  relationship to the opportunity.

### External legal intake (`POST /crm/intake/legal`)

- One signed server-to-server route for the public website form; there is no
  anonymous CRUD and no visual Workflow Webhook trigger in this application.
- The raw body is verified with HMAC-SHA256, a bounded timestamp window and a
  constant-time compare before JSON parsing; body size and per-client rate
  limits apply. The secret stays in server configuration
  (`crmIntake.hmacSecret`), never in browser JavaScript.
- A strict allowlist accepts only `name`, `email`, `phone`, `companyName`,
  `subject`, `message` and `requestedOutcome`.
- A durable receipt keyed by source and event id makes retries idempotent
  (`201` new, `200` identical retry, `409` same id with another payload); the
  response never says whether an e-mail already exists.
- The contact is matched by normalized e-mail; an organization is linked only
  when it already exists, so no fictional company is created. The lead belongs
  to the configured intake owner, never to `SYSTEM_ACTOR`.
- The owner notification is a durable outbox row committed with the lead and
  delivered by a retrying job, not by `afterCommit` alone.
- The shared domain service in `server/providers/crm-intake.ts` also serves the
  lead form and Mail capture; details are in `docs/crm-intake-bridge.md`.

### Opportunities, tasks, activities

`crmOpportunities.companyId` is optional; an opportunity needs a company, a
contact, or both — never neither. Tasks and activities carry the contact
without a company for person-only clients.

### Legal matters (`crmMatters`)

A matter is the unit of legal work behind a client relationship. It stores a
unique `matterNumber`, a `title`, an optional `description`, a `status`
(`open`, `pending`, `closed`), the client links (`clientCompanyId`,
`clientContactId`), the originating links (`leadId`, `opportunityId`), the
`ownerId`, and `openedAt`/`closedAt`.

- One lead can hold many matters; the lead detail lists them and can create a
  matter or link an existing one, inheriting the lead's client when the matter
  has none.
- Matters are a normal composite resource (`crm.matters`) with view, create,
  edit and delete actions; the page lives at `/crm/matters`.
- Every create and link re-checks visibility of the client, lead and
  opportunity it references; an invisible record is denied like a missing one.
- A duplicate `matterNumber` answers `ALREADY_EXISTS` (409).

### Workspace

The sidebar groups the CRM into Leads, Clients (organizations and people),
Legal matters, Opportunities and Tasks. Leads is one workspace with two views:
"All leads" (the full list, the default) and "Needs decision" (only leads that
still need a human decision). The view is URL state (`/crm/leads?queue=inbox`
for the review view), and `/crm/inbox` redirects there so old bookmarks and
links keep working.

Pages share one design system and application shell: semantic theme tokens,
the shadcn/ui primitives and NocoBase UI Library components, the standard page
frame and header, and URL-backed list state. The Opportunities page is its
pilot, and `docs/design-system.md` documents the conventions for the next
pages.

The main menu also answers digits: `1`–`8` open Home, Inbox (the leads review
view), Leads, Companies, Contacts, Legal matters, Opportunities and Tasks, and
`9` opens More with Legal deadlines, Mail and Knowledge. Numbers follow the
permission-filtered menu, so a hidden entry is neither shown nor reachable and
never shifts another number, and digits typed into a form, filter, search field
or editor are left alone. The full specification is
`docs/keyboard-number-navigation.md`.

## Permissions

`crm.clientRelationships` and `crm.matters` are regular composite resources
granted explicitly per role. Standard writes keep their idempotency keys and
mutation receipts; duplicate business keys answer `ALREADY_EXISTS` (409) and
lifecycle violations map to 400/409 as before.

## Data model summary

| Collection               | Change                                                                  |
| ------------------------ | ----------------------------------------------------------------------- |
| `crmCompanies`           | + `nip` (unique), `krs` (indexed), `regon` (indexed), `legalForm`       |
| `crmContacts`            | `companyId` nullable                                                    |
| `crmOpportunities`       | `companyId` nullable; company, contact, or both required                |
| `crmLeads`               | + `intakeSource`, `intakeSummary`, `requestedOutcome`, `prospectStatus` |
| `crmClientRelationships` | new: lead/opportunity × contact/company with `partyRole`                |
| `crmMatters`             | new: matter number, status, client and lead/opportunity links           |
| `crmIntakeReceipts`      | new: durable source + event id receipt with payload hash                |
| `crmIntakeOutbox`        | new: pending required effects committed with the business write         |

Migrations: `202612150002_crm_person_and_organization_clients`,
`202612170001_create_crm_matters` and `202612190001_create_crm_intake`
(up/down tested with retained data).

## Acceptance criteria

- Independent person-only (B2C) and organization-linked (B2B) creation.
- Lead conversion for both types, including downstream tasks and activities.
- Duplicate-identifier and concurrent-conversion regression covered.
- Invalid non-empty NIP is rejected in company create/edit forms and on the server; a valid NIP triggers the existing lookup, and clearing it removes only values sourced from that lookup.
- Foreign-record and unauthorized-access rejection on every write path.
- A lead can hold several matters; linking an existing matter inherits its
  client; the workspace reaches Leads, Clients, Legal matters, Opportunities
  and Tasks.
- The numbered menu opens each section by digit, `9` toggles More, and digits
  typed into a field stay in the field.
- A correctly signed intake creates one lead and one client relationship; a
  retry creates nothing, a changed payload under the same event id is a 409,
  and an unsigned request is a 401.
- No regressions in the existing CRM test suites.
