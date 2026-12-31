# CRM — product requirements and system documentation

> Product and system documentation source for the CRM Knowledge tab
> (`/crm/knowledge`). Keep the Knowledge entries aligned with shipped behavior.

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

Localization: the application interface is fully translated into Polish for
every app-owned screen. `client/locales/pl-PL.ts` is an overlay on the English
copy (`en-US`), so an untranslated term falls back instead of showing a raw key.
Plugin- and extension-owned pages keep the copy of their own package.

## Functional requirements by module

### Companies (`crmCompanies`)

A company is an organization and has no email field: an email address belongs
to a person (`crmContacts.email`). The company list, create/edit form, quick
preview and Customer 360 never show or accept a company email, and every
company endpoint rejects an `email` key instead of silently storing it. One
company can have many contact persons.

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
client; with one, it is that organization's person. The contact owns its
`email` and `phone`; changing a company never changes a contact's email.
The company quick preview and Customer 360 list its people (name, title,
email, phone) with a link to each profile, an empty state with **Add contact
person**, and an error state when the contacts read is refused.

### Customer 360 and company relationships

The profile at `/crm/customers/:customerType/:customerId` uses the existing
company and contact records. It groups identity and company people, the
relationship timeline, opportunities, delivery projects, lead history, tasks
and meetings, emails, attachments, notes and decisions, legal matters, and
recent activity. Related records open in a drawer at
`/crm/customers/:customerType/:customerId/record/:recordKind/:recordId`.

- Relationship sections show their own loading, failure and empty states.
  A contacts read failure remains an error; it never tells the user that the
  company has no people. Delivery projects use their existing list read and
  keep its failure separate from the profile sections.
- Companies show linked people and each person's email. The organization has
  no email field or email value in its identity card.
- **Create lead** opens the lead form with the company selected. **Create
  project** lists the caller-visible won opportunities, creates a project from
  the selected one, or opens its existing project. With no won opportunity,
  the action is disabled and explains Lead → Opportunity → Won → Project.
- **Add contact person** saves a person linked to the company. **Add note**
  records a note, decision, arrangement, meeting or email. **Upload
  attachment** stores a file up to 20 MB. The related-record drawer shows the
  saved record and supports its authorized delete or download action; changes
  refresh the mounted profile.
- The profile, company relationship actions, forms and record drawer have
  complete en-US, zh-CN and pl-PL text. The profile fits 1440 px and 390 px,
  supports light and dark themes, keyboard actions and touch.

### Legacy company email migration

`202612190001_remove_crm_company_email` removes `crmCompanies.email` without
losing a value:

- A company with exactly one contact whose email is empty hands its address to
  that contact; an existing contact email is never overwritten.
- A company with no contact, several contacts, or one contact that already has
  an email keeps its value in `crmCompanyEmailMigrationReview` (`companyId`,
  company-name snapshot, `legacyEmail`, `status`, `resolutionContactId`,
  `resolvedAt`, `resolvedBy`, decision note). The queue is not part of the
  company model and is reachable only through the administrative
  `crm.companyEmailMigration` capability, never through regular CRM endpoints.
- An administrator can assign the address to a chosen person (refused when
  that person already has a different email) or mark it outdated; the decision
  trail stays on the row.
- `down` restores the column and the values that were not resolved by a
  person. A manual resolution makes the rollback refuse explicitly instead of
  overwriting contact data.

### Projects (`crmProjects`)

A project is delivery work started from a **won** opportunity, per PM-20.
`sourceOpportunityId` is unique, so one opportunity has at most one project.
`POST /api/crmOpportunities/:id/project` re-checks the opportunity's visible
won stage on the server and returns the existing project on repeat; active or
lost opportunities answer 400. `GET /api/crmCompanies/:id/wonOpportunities`
lists the visible won opportunities with any project already created for
them, so the company preview can offer selection instead of filtering in the
browser. The company quick preview and Customer 360 share **Create lead** and
**Create project**; without a won opportunity the project action explains the
sequence Lead → Opportunity → Won → Project.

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
- Conversion requires `prospectStatus = qualified`, a contact or a company, and
  the caller's lead convert plus opportunity create permissions. An
  unqualified lead answers `CRM_LEAD_NOT_QUALIFIED` (400) even through the
  direct API. It creates the opportunity, claims the lead with a conditional
  update in the same transaction (a losing concurrent conversion rolls its
  opportunity back), and copies the client relationship to the opportunity.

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

The Opportunities page shows a Pipedrive-style next-activity health dot on
every Kanban card and List row, computed by one shared helper in
`client/pages/crm/opportunity-board-utils.ts`:

- `scheduled` (green): the nearest open activity has a valid `dueAt` later
  than now;
- `missing` (yellow): no open activity, or the nearest open activity has no
  valid due date;
- `overdue` (red): the nearest open activity's `dueAt` has already passed.

Only open / in-progress activities count; `done`, `completed` and `cancelled`
never are the next activity. Several activities are ordered by due instant
(not by raw date string), so a day change, a time zone or DST cannot change
the pick. `expectedCloseDate` is never used as a stand-in for an activity.
The dot is a real button carrying `data-activity-health` and opening a
popover with activity type, subject, local due time and status; a yellow state
with no activity says so and offers "Add activity" only when the viewer may
create. Without `crm.tasks/view` the indicator is not rendered and no
activity details are fetched; a failed read shows an explicit unavailable
state, never "no activity". Activity type comes from `crmTasks.activityType`
(`call`, `meeting`, `email`, `follow_up`, `task`) while task status stays a
separate field. Activity changes refresh the indicator through the
data-change bus, without a full page reload.

The current stage is shown once per view: the Kanban column header, the
drawer header next to the title, and the single Stage column in the List.
Cards keep only the "Advance to ..." next-step action (and drag-and-drop when
permitted) rather than a stage pill or stage dropdown; the stage change
history stays as audit.

The opportunity pipeline is a lifecycle (`new → qualified → proposal →
negotiation → won`, with `lost` reachable from the active stages). The stage
moves only through `POST /crmOpportunities/:id/fire`; forms and CRUD never
write it.

### Projects (`crmProjects`)

A project is the delivery unit opened by a won opportunity. It is a separate
model, never an opportunity stage or a legal matter.

- Fields: `title`, `description`, `sourceOpportunityId`, `companyId`,
  `contactId`, `ownerId`, `status`, `createdAt`, `updatedAt`.
- `sourceOpportunityId` is unique in the database: one opportunity opens at
  most one project, even under concurrent requests. The project inherits the
  opportunity's client links and owner; it never invents a company.
- Statuses: `planned`, `in_progress`, `on_hold`, `completed`, `cancelled`.
  They are project states, not sales stages.
- Winning an opportunity (`win` transition) creates the project inside the
  same database transaction as the stage change. A refused win leaves the
  opportunity in negotiation and writes no project.
- `POST /crmOpportunities/:id/create-project` repeats the action safely: it
  refuses a non-won opportunity (`CRM_OPPORTUNITY_NOT_WON`, 400) and answers
  with the existing project (`created: false`) instead of a duplicate.
- There is no generic create route for projects; `/crmProjects/create` is not
  a second path. The page `/crm/projects` lists them and opens a detail drawer
  with the source opportunity, client, owner, status and delivery tasks.
- Delivery tasks are `crmTasks` rows carrying `projectId`; sales tasks stay on
  the opportunity and the two pipelines are not mixed.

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

### Legal deadlines (`crmLegalDeadlines`)

The register at `/crm/legal-deadlines` tracks court, contractual and statutory
deadlines with their case, type, due date and time, source, calculation basis,
responsible person, verification status, fulfillment status and notes.

- Three views share one search and one set of filters (case, responsible
  person, type, fulfillment status): the list, the calendar and the at-risk
  view. A filtered empty result reads as "no results", not "no data".
- The risk level and every risk condition always carry their text and an
  icon; colour only reinforces them. Levels are on track, attention, warning
  and critical; conditions are overdue, due soon, unfulfilled, unverified and
  missing responsible person.
- The calendar shows the deadlines of a month and of the selected day, moves
  between months by button or keyboard, keeps every day focusable and works
  at 390 px without horizontal scrolling and on touch.
- A critical deadline needs a second-person confirmation, from someone other
  than the responsible person, before it can be verified. The responsible
  person can neither confirm their own deadline nor verify it without that
  confirmation, and the interface explains the refusal. A confirmation records
  its outcome, note, person and time.
- The detail dialog shows the record, its risk, quick fulfillment and
  verification changes, the confirmation and the status history (field,
  previous → new value, person, time) with its own loading, empty and retry
  states.
- Reading states are shared by every view: loading, a failure with a retry
  that keeps already loaded rows, no data and no results. A write failure is
  shown next to the action that caused it.
- Every visible string is complete in en-US, zh-CN and pl-PL.

### Workspace

The sidebar groups the CRM into Leads, Clients (organizations and people),
Legal matters, Opportunities, Projects and Tasks. Leads is one workspace with two views:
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

`crm.clientRelationships`, `crm.matters`, `crm.projects` and
`crm.companyEmailMigration` are regular composite resources granted explicitly
per role. The project create action also reads the source opportunity and the
client pickers, and winning an opportunity requires the opportunity advance
action plus project create. The migration review queue is granted only through
`crm.companyEmailMigration`, never as part of a company permission. Standard writes keep their idempotency keys and
mutation receipts; duplicate business keys answer `ALREADY_EXISTS` (409) and
lifecycle violations map to 400/409 as before.

## Data model summary

| Collection                       | Change                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `crmCompanies`                   | + `nip` (unique), `krs` (indexed), `regon` (indexed), `legalForm`; − `email` |
| `crmContacts`                    | `companyId` nullable; keeps `email`/`phone`                                  |
| `crmCompanyEmailMigrationReview` | new: preserved legacy company emails and their resolution trail              |
| `crmProjects`                    | new: title, status, unique `sourceOpportunityId`, client and owner links     |
| `crmOpportunities`               | `companyId` nullable; company, contact, or both required                     |
| `crmLeads`                       | + `intakeSource`, `intakeSummary`, `requestedOutcome`, `prospectStatus`      |
| `crmClientRelationships`         | new: lead/opportunity × contact/company with `partyRole`                     |
| `crmMatters`                     | new: matter number, status, client and lead/opportunity links                |
| `crmTasks`                       | + `projectId` (nullable, delivery task link)                                 |
| `crmIntakeReceipts`              | new: durable source + event id receipt with payload hash                     |
| `crmIntakeOutbox`                | new: pending required effects committed with the business write              |

Migrations: `202612150002_crm_person_and_organization_clients`,
`202612170001_create_crm_matters`,
`202612190001_remove_crm_company_email`,
`202612190001_create_crm_projects` and `202612190001_create_crm_intake`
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
- `crmCompanies.email` is absent from schema, API, types and UI; contact email
  stays editable and visible by permission.
- Legacy company emails are transferred or preserved for manual resolution
  with no silent loss; the review queue is administrative and keeps its trail.
- The company preview lists its people and starts a lead; a project is
  possible only from a won opportunity.
- A qualified lead converts to an opportunity; an unqualified one is refused
  by the UI and the API.
- Winning an opportunity opens exactly one linked project with its delivery
  tasks; repeating the action returns the same project. Lost and active
  opportunities open none.
- A refused win (stale version) leaves the opportunity unchanged and writes
  no project.
- A member without project grants cannot view, list or create projects.
- The Polish locale translates every key an app-owned screen uses, with Polish
  plural forms, interpolation placeholders preserved and English only as the
  documented fallback for untranslated terms.
- The legal deadline risk level and each risk condition read as text or icon, never by colour alone; the register, at-risk table and calendar share loading, error with retry, empty and no-results states.
- A critical deadline cannot be verified by its responsible person or without a second-person confirmation; the confirmation and the status history are visible in the detail dialog.
- The calendar navigates months and days by keyboard, works on touch at 390 px without horizontal scrolling, and every legal deadline string is complete in en-US, zh-CN and pl-PL.
- No regressions in the existing CRM test suites.
