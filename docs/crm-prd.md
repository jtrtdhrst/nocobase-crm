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
entries, and the unified client-relationship model. Out of scope: raw email
storage (mail intake keeps its source identity in the mail-source columns; the
CRM stores only a minimal intake summary), and any second data layer or
orchestrator for client handling.

## Functional requirements by module

### Companies (`crmCompanies`)

Optional Polish business identifiers: `nip` and `krs` (unique), `regon`
(indexed), and free-text `legalForm`. Identifiers are stored as digits only.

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

### Opportunities, tasks, activities

`crmOpportunities.companyId` is optional; an opportunity needs a company, a
contact, or both — never neither. Tasks and activities carry the contact
without a company for person-only clients.

## Permissions

`crm.clientRelationships` is a regular composite resource granted explicitly
per role. Standard writes keep their idempotency keys and mutation receipts;
duplicate business keys answer `ALREADY_EXISTS` (409) and lifecycle violations
map to 400/409 as before.

## Data model summary

| Collection               | Change                                                                  |
| ------------------------ | ----------------------------------------------------------------------- |
| `crmCompanies`           | + `nip` (unique), `krs` (unique), `regon`, `legalForm`                  |
| `crmContacts`            | `companyId` nullable                                                    |
| `crmOpportunities`       | `companyId` nullable; company, contact, or both required                |
| `crmLeads`               | + `intakeSource`, `intakeSummary`, `requestedOutcome`, `prospectStatus` |
| `crmClientRelationships` | new: lead/opportunity × contact/company with `partyRole`                |

Migration: `202612150002_crm_person_and_organization_clients` (up/down tested
with retained data).

## Acceptance criteria

- Independent person-only (B2C) and organization-linked (B2B) creation.
- Lead conversion for both types, including downstream tasks and activities.
- Duplicate-identifier and concurrent-conversion regression covered.
- Foreign-record and unauthorized-access rejection on every write path.
- No regressions in the existing CRM test suites.
