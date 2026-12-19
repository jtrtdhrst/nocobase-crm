# CRM client model

A CRM client is a person, an organization, or a person linked to an
organization. Never force a private person into a dummy company record, and
never duplicate a company to represent a person.

## Records and links

- `crmContacts.companyId` is nullable. A contact without a company is a
  private person client; a contact with one is that organization's person.
- `crmOpportunities.companyId` is nullable. An opportunity needs a company,
  a contact, or both — never neither.
- `crmCompanies` carries optional Polish identifiers: `nip` is unique, `krs`
  and `regon` are indexed, `legalForm` is free text. Identifiers are stored
  as digits only. KRS is not unique because the VAT registry can report a
  KRS that another company row already holds.
- `crmClientRelationships` is the unified party model: one row links a lead
  or an opportunity to a contact and/or company with a `partyRole` of
  `client`, `other_party`, or `representative`. Lead create/update and
  opportunity create/convert maintain the `client` row; other parties are
  registered through `POST /crmClientRelationships/create`. The legacy
  `companyId`/`contactId` columns stay authoritative for the client link
  the forms already use — relationships mirror and extend them, they do not
  replace them.

## Leads: intake and prospect status

- A lead records how it arrived (`intakeSource`), a short `intakeSummary`,
  and the `requestedOutcome`. Keep the summary minimal; never copy raw
  message bodies into the CRM. Mail-sourced leads keep their source
  identity in the mail-source columns instead.
- `prospectStatus` (`new`, `contacted`, `qualified`, `converted`,
  `disqualified`) is the lead's own lifecycle and is independent of the
  opportunity pipeline stage. Conversion sets it to `converted`; editing a
  converted lead cannot change it. Opportunity stages never write back to
  the lead.
- Conversion requires a contact or a company. It creates the opportunity,
  claims the lead with a conditional update inside the same transaction,
  and copies the client relationship to the opportunity. A concurrent
  conversion that loses the claim rolls back its opportunity.

## Sales activities

- `crmTasks.activityType` classifies a sales activity as `call`, `meeting`, `email`, `follow_up` or `task`. New and pre-existing records default to `task`; the category is independent of task status. Keep the client options, server validation and both locale labels aligned.
- The opportunity next-activity dot is computed once by `nextActivityState()` in `client/pages/crm/opportunity-board-utils.ts` and rendered by `OpportunityActivityIndicator` in both Kanban and List. Do not duplicate the calculation, compare raw date strings, or treat `expectedCloseDate` as an activity. Without `crm.tasks/view` no activity details are fetched and no yellow "no activity" dot is shown; a failed read is an explicit unavailable state.
- The sales task workflow does not record elapsed time. Do not add a timer, tracked-time column or time-entry action to Tasks. Existing `crmTaskTimeEntries` rows remain stored for historical Customer 360 context; this change does not delete or rewrite them.
- Opportunities keeps its List/Kanban presentation in the `view` query parameter (`?view=list` or `?view=kanban`). The navigation menu owns the contextual view switch; the page reads the URL rather than keeping a separate local selection.

## Legal matters

- `crmMatters` is the unit of legal work: a unique `matterNumber`, `title`,
  optional `description`, `status` (`open`, `pending`, `closed`), the client
  links (`clientCompanyId`, `clientContactId`), the originating `leadId` and
  `opportunityId`, `ownerId`, and `openedAt`/`closedAt`.
- One lead can hold many matters. The lead detail creates a matter from the
  lead or links an existing one; a linked matter with no client inherits the
  lead's client. The page is `/crm/matters`.

## Permissions

- Every write re-checks visibility of the referenced company, contact,
  lead, opportunity and matter under the caller's scopes; an invisible
  record is denied like a missing one. `crm.clientRelationships` and
  `crm.matters` are regular composite resources — grant them explicitly per
  role.
- Standard writes keep their idempotency keys and mutation receipts. Do
  not add a second orchestrator or data layer for client handling.
