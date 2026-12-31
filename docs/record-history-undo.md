# CRM Record History and Safe Undo

Status: architecture decision and implementation specification  
Target: NocoBase 3 application, CRM business records  
Branch: `feature/record-history-undo`

## Decision

Implement an application-owned Record History service for CRM business data. Do not treat the existing `@nocobase/audit` package as record versioning: audit events describe operations and their outcomes; they are not reliable before/after snapshots and cannot restore a previous record state.

Do not install or copy the NocoBase 2.x `@nocobase/plugin-record-history` into this NocoBase 3 application. The repository is a NocoBase 3.0.0-beta.1 application and its current architecture uses application-owned Hono routes, repositories, authorization policies and migrations.

The history service is separate from the existing domain-specific histories (for example `lifecycleTransitions` and `crmLegalDeadlineEvents`). Those remain authoritative for their domain semantics; the generic record history links to them where useful and must not create duplicate domain events.

## Existing architecture findings

- The application is a NocoBase 3.0.0-beta.1 app (Node.js 24+, pnpm 11.28.5).
- Business schema changes belong in immutable migrations under `database/main/migrations/`; package-owned migrations belong in the package's declared migration directory. Generated collection artifacts must not be edited.
- Business HTTP APIs are registered from `server/routes/index.ts`; CRM APIs are concentrated in `server/routes/crm.ts` and use Hono, `DatabaseManager`, repositories and authorization policies.
- Shared application services are registered through `server/providers/index.ts`; the CRM provider is `server/providers/crm.ts`.
- Standard writes use the repository submission/idempotency mechanism. New history writes must join the same business transaction and must not introduce a second mutation orchestrator.
- The CRM model includes companies, contacts, leads, opportunities, matters, tasks, client relationships, attachments and domain-specific event collections. The CRM provider registers these as authorization resources.
- `@nocobase/audit` is imported in `client/plugins.ts` only for audit locales. This does not register a record-history feature or prove database-backed audit storage is configured.
- The existing AI privacy guard audits metadata about guarded AI reads and deliberately stores no business values. It is not a suitable store for reversible record snapshots.

## Scope for first release

Track business records that users can create, edit or delete through CRM operations:

- `crmCompanies`
- `crmContacts`
- `crmLeads`
- `crmOpportunities`
- `crmClientRelationships`
- `crmMatters`
- `crmTasks`
- `crmNotes`
- `crmLegalCases`
- `crmLegalDeadlines`

Include additional collections only after their write paths, data sensitivity and restore semantics are mapped. Do not automatically snapshot every NocoBase system collection, plugin table, configuration table, queue or audit table.

Files and attachment binaries are out of scope for generic restore in the first release. Their metadata may be recorded, but a metadata rollback must never claim to restore a deleted binary.

## Storage model

Create an application-owned append-only collection, provisionally `crmRecordHistory`, with:

- `id`: immutable history event identifier;
- `collectionName`, `recordId`: target identity;
- `operation`: `create | update | delete | restore`;
- `actorUserId`, `actorType`: authenticated user/service identity;
- `createdAt`: server timestamp;
- `requestId` / `correlationId`: traceability;
- `beforeSnapshot`, `afterSnapshot`: allowlisted JSON snapshots (null where not applicable);
- `changedFields`: field names and before/after values for diff display;
- `source`: route/domain operation identifier;
- `revertsHistoryId`: history event being reversed, when this is an undo;
- `recordVersion`: monotonic version for this record.

Add indexes for `(collectionName, recordId, createdAt)`, `actorUserId`, and `revertsHistoryId`. Store the complete event atomically with the business mutation. History rows are immutable; no ordinary edit/delete endpoint is exposed.

Snapshot fields must be explicitly allowlisted per collection. Never store passwords, API keys, authentication tokens, secrets, or transient computed values. Treat personal data as sensitive: use the existing privacy/security architecture to decide which fields may be snapshotted and whether protected values require encryption at rest. Do not silently duplicate unprotected PII into a history table. Retention and deletion requests must be explicitly designed before production enablement.

## Mutation integration

All supported create/update/delete/restore paths must pass through one server-side history boundary. It must cover both:
1. custom CRM Hono handlers in `server/routes/crm.ts` (including domain actions that mutate records);
2. standard repository mutation endpoints mounted by the CRM router.

For each mutation:
1. authenticate and authorize using the existing resource/action and record-scope policies;
2. load the pre-image using the same authorized transaction/connection;
3. validate the requested mutation and execute existing domain rules;
4. load the post-image;
5. compute the diff from allowlisted fields;
6. append the history event in the same transaction;
7. commit once; if the history insert fails, roll back the business mutation too.

Do not infer actor identity from request bodies. Do not log request/response bodies as snapshots. Avoid duplicate history entries when a domain operation performs multiple low-level writes for one logical change: define the logical event boundary and include related-record changes explicitly or link them through a shared correlation ID.

Before implementation, verify the NocoBase 3 database transaction and repository APIs in the installed app skills/source. Do not assume a v2 hook or ORM event API works in v3.

## Undo / restore semantics

Undo is a new compensating mutation, never deletion or editing of prior history.

For an update undo:
- require current edit permission and current visibility of the record;
- require that the record still has the version expected by the undo request (optimistic concurrency);
- restore only selected allowlisted fields from the event's `beforeSnapshot`;
- re-run validation and domain invariants (for example NIP validation, relationship consistency, lifecycle rules);
- write a new `restore` history event whose `revertsHistoryId` points to the original event.

If the record changed after the selected version, reject the undo with a conflict and show the newer changes. Never silently overwrite later work.

For a delete undo:
- first support only collections whose delete/restore behavior is explicitly implemented and tested;
- restore the original identifier only if it is still available and all required relations/invariants can be satisfied;
- reject restoration if dependent data or unique constraints conflict;
- do not claim to restore attachment binaries or external side effects.
- Prefer a future soft-delete policy only if it can be introduced consistently without breaking current CRM semantics.

Create undo is a delete compensation and must follow the same permission, dependency and conflict rules. It is not a physical purge of history.

## Permissions and UI

Expose read history and restore as separate permissions, scoped to the target CRM resource. History access must never bypass the target record's current visibility rules. A user who cannot view a record must not discover its history through a direct API call.

Add a History section/timeline to record detail views, showing actor, time, operation, changed fields and before/after values. Add a field-level diff view and a confirmation step for restore that previews the exact values to be changed. Do not expose a global history browser to ordinary users by default.

Only users with the restore action may execute undo. History read access and restore access must be represented in the existing authorization catalog/workspace and tested with ordinary roles; do not grant wildcard access to `authenticated:*`.

## Acceptance tests

- Create, update and delete produce exactly one logical history event.
- A failed validation, denied write or rolled-back transaction produces no successful history event.
- A successful business mutation and its history event commit or roll back together.
- Actor, request ID, timestamp, collection and record ID are correct.
- Diff includes only allowlisted fields and represents null/empty values correctly.
- Sensitive fields are excluded or protected according to the approved policy.
- Unauthorized users cannot read history or restore records outside their scope.
- Update undo restores selected fields and appends a compensating event.
- A stale undo is rejected without changing the record.
- Delete restore handles unique-key and relation conflicts safely.
- Repeating the same idempotency key does not duplicate history.
- Existing domain event histories remain intact and are not duplicated.
- Migration up/down is tested against a real disposable database; rollback does not drop history rows silently in production.
- E2E verifies the timeline and restore confirmation against the running application.

## Delivery sequence

1. Map every write path and classify collections/fields; identify any writes outside the CRM API.
2. Verify transaction and repository extension points in the installed NocoBase 3 packages.
3. Add the append-only history schema and server service, with unit/integration tests.
4. Instrument all CRM mutation paths and prove transaction atomicity/idempotency.
5. Add history read/restore APIs with existing authorization policies.
6. Add the detail timeline and restore preview/confirmation UI.
7. Run focused tests and disposable-app Playwright E2E; document any collection/path not covered.

Do not enable the feature as “complete” until all supported mutation paths are covered and the tests above pass.
