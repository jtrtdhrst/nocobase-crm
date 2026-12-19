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
entries, work planning (the Planner), legal matters, and the unified
client-relationship model. Out of scope: raw email storage (mail intake keeps
its source identity in the mail-source columns; the CRM stores only a minimal
intake summary), and any second data layer or orchestrator for client handling.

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
- Conversion requires `prospectStatus = qualified`, a contact or a company, and
  the caller's lead convert plus opportunity create permissions. An
  unqualified lead answers `CRM_LEAD_NOT_QUALIFIED` (400) even through the
  direct API. It creates the opportunity, claims the lead with a conditional
  update in the same transaction (a losing concurrent conversion rolls its
  opportunity back), and copies the client relationship to the opportunity.

### Opportunities, tasks, activities

`crmOpportunities.companyId` is optional; an opportunity needs a company, a
contact, or both — never neither. Tasks and activities carry the contact
without a company for person-only clients.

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

### Planner (`/planner`, `crmTaskScheduleBlocks`)

The Planner is a work-planning surface beside the task list. It keeps
`crmTasks` as the one task identity and adds planned intervals as a separate
entity:

- `crmTasks` gains task-level `priority` (`urgent`, `high`, `normal`, `low`),
  a nullable positive `timeEstimateMinutes`, and a nullable `assigneeId` user
  reference. `ownerId` remains the creator/owner; `dueAt` remains a deadline,
  not a planned start.
- `crmTaskScheduleBlocks` stores one planned interval: `taskId`, `userId`
  (the Planner owner of the interval), `startAt`/`endAt` as UTC instants, the
  IANA `timezone`, an optimistic-concurrency `version`, and timestamps. Task,
  user and interval columns are indexed; overlapping blocks stay allowed and
  are warned about.
- A block is not a time entry and not a deadline. Scheduling, moving,
  resizing or removing a block never changes `dueAt`, task status, `ownerId`
  or recorded time. Removing a block deletes only that interval, never the
  task. Blocks are private to their `userId`: another user's blocks are not
  readable or writable, whatever record scope their role has.

The `/planner` page shows a backlog of unscheduled tasks beside a Monday-first
week grid (day headers, time scale, current-time line, previous/next/Today,
timezone indicator). Interactions: drag a backlog task onto a slot (duration
from the estimate, 60 minutes by default), drag a block to move it, resize
either boundary with a 15-minute snap and a 15-minute minimum, click an empty
slot to create a task with its block, use the plus action to create a task
without a slot, and open a task preview listing all its blocks. A keyboard
"Schedule task" action is the alternative to drag-and-drop. Saves are
optimistic and roll back with a message on failure or version conflict.

Planner API (all under `/api/planner`, all authenticated and authorized):
`GET /options`, `GET /board?from&to`, `POST /tasks`, `PATCH /tasks/:id`,
`POST /scheduleBlocks`, `PATCH /scheduleBlocks/:id` (version-checked) and
`DELETE /scheduleBlocks/:id`. The composite resource `crm.tasks` gains a
`schedule` action granting the schedule-block scopes; create, move and resize
use idempotency keys or optimistic versions.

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

`crm.clientRelationships`, `crm.matters` and `crm.projects` are regular
composite resources granted explicitly per role. The project create action
also reads the source opportunity and the client pickers, and winning an
opportunity requires the opportunity advance action plus project create.
Standard writes keep their idempotency keys and mutation receipts; duplicate
business keys answer `ALREADY_EXISTS` (409) and lifecycle violations map to
400/409 as before.

The Planner extends `crm.tasks` with a `schedule` action. Its policy covers
`crmTasks` and `crmTaskScheduleBlocks` (and the company, contact and
opportunity pickers); a role without it cannot read the board or change
blocks, and even with it a user only ever sees and edits their own blocks.

## Data model summary

| Collection               | Change                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `crmCompanies`           | + `nip` (unique), `krs` (indexed), `regon` (indexed), `legalForm`                                       |
| `crmContacts`            | `companyId` nullable                                                                                    |
| `crmOpportunities`       | `companyId` nullable; company, contact, or both required                                                |
| `crmLeads`               | + `intakeSource`, `intakeSummary`, `requestedOutcome`, `prospectStatus`                                 |
| `crmClientRelationships` | new: lead/opportunity × contact/company with `partyRole`                                                |
| `crmMatters`             | new: matter number, status, client and lead/opportunity links                                           |
| `crmProjects`            | new: title, status, unique `sourceOpportunityId`, client and owner links                                |
| `crmTasks`               | + `projectId` (nullable, delivery task link), `priority`, `timeEstimateMinutes`, `assigneeId` (indexed) |
| `crmTaskScheduleBlocks`  | new: planned interval per task and user, UTC instants, `timezone`, `version`                            |

Migrations: `202612150002_crm_person_and_organization_clients`,
`202612170001_create_crm_matters`, `202612180001_add_crm_planner` and
`202612190001_create_crm_projects` (up/down tested with retained data).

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
- A qualified lead converts to an opportunity; an unqualified one is refused
  by the UI and the API.
- Winning an opportunity opens exactly one linked project with its delivery
  tasks; repeating the action returns the same project. Lost and active
  opportunities open none.
- A refused win (stale version) leaves the opportunity unchanged and writes
  no project.
- A member without project grants cannot view, list or create projects.
- Planner: a backlog task dragged onto a slot persists a block with the
  estimate-derived duration; moves and both resize boundaries persist across a
  reload; a slot click creates a task with its block and the plus action
  creates one without; one task keeps two independent blocks; removing a block
  keeps the task, deadline, status and time entries; a stale version rolls the
  optimistic UI back with a message; another user's blocks are unreadable and
  unwritable; the page is keyboard operable and does not overflow a phone.
- No regressions in the existing CRM test suites.
