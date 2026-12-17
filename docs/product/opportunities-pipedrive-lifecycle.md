# Opportunities: Pipedrive-style sales lifecycle

## Shipped in the opportunities UX change

- The active pipeline contains only `New`, `Qualified`, `Proposal` and `Negotiation`.
- `Won` and `Lost` are terminal outcomes, not Kanban stages. They are available through separate outcome filters.
- Stage movement remains forward-only and uses the existing opportunity lifecycle. A deal can be marked Won from Negotiation and Lost from any active stage.
- Deal cards surface the next open task when the viewer has CRM task-read permission. Cards are ordered by overdue activity, due-today activity, future activity and deals with no activity.
- Opportunity deletion is permission-checked, confirmed in the UI and blocked while linked tasks, legal matters, converted leads or client relationships still reference the opportunity.

## Multi-pipeline data model still required

The current CRM has one hard-coded opportunity lifecycle in `server/lifecycles/opportunity.ts`. There is no `crmPipelines` collection and no `pipelineId` on opportunities. A multi-pipeline selector would therefore be cosmetic until the model exists.

1. Add `crmPipelines` with a stable ID, name, default/active flags, owner or team scope and ordered stage definitions.
2. Add nullable `pipelineId` to `crmOpportunities`; backfill existing records to a default pipeline before making it required.
3. Move stage definitions and allowed transitions out of the one hard-coded lifecycle. Validate moves on the server with authorization and lifecycle-version checks.
4. Add pipeline management (create, rename, reorder stages, archive) before exposing the selector. Archiving must not silently move open deals.
5. The selector must list only pipelines visible to the current user, retain its selection in the URL and show counts and values for that pipeline.

## Full lead → opportunity → project cycle still required

The current CRM supports Lead → Opportunity through `POST /crmLeads/:id/convert`. It does not expose Opportunity → Lead, and it has no `crmProjects` collection or project route. Do not render buttons that imply these operations exist until the data model and server-side mutations are in place.

- **Lead → Opportunity:** retain the current transaction-based conversion. Keep the source lead and its related tasks/history linked to the converted opportunity.
- **Opportunity → Lead:** when a source lead exists, reopen that same lead rather than creating a duplicate. Otherwise create a new lead and record its source opportunity. Preserve company/contact, owner, notes, tasks and conversion history. Do not silently delete or close the opportunity.
- **Opportunity → Project:** add a distinct `crmProjects` entity for post-sale delivery. Link it to the originating opportunity, client company/contact and owner; keep project statuses and delivery tasks separate from sales stages.
- Make conversions authorized and idempotent. Prevent duplicate projects with a unique source-opportunity constraint unless multiple projects per deal are explicitly supported.

## Acceptance criteria

- Won/Lost never appear as active pipeline columns and remain available through their filters.
- The server rejects backwards stage movement, even when a client bypasses the UI.
- Task visibility follows `crm.tasks/view`; unavailable task data is never displayed as “no activity”.
- Every conversion preserves the source link and related tasks, and is safe to retry.
- A project can be opened from its originating opportunity and vice versa.
- Deletion respects `crm.opportunities/delete`, requires explicit confirmation and never silently orphans dependent records.
