# CRM intake and Lifecycle bridge

## Why a dedicated route

In this NocoBase 3 application an external HTTP callback is not a visual
Workflow Webhook trigger. The `@nocobase/plugin-workflow-webhook` plugin is not
part of this application and must not be added. A trusted external source calls
one application route, and the route reaches the shared CRM domain service. The
opportunity pipeline stays on `@nocobase/lifecycle`: the state lives in the
record's own `stage` field and transitions are declared in
`server/lifecycles/opportunity.ts`.

## Shared domain service

`server/providers/crm-intake.ts` owns the operations every channel uses. It is
registered as `crmIntakeToken` by `CrmProvider` and never reads a request
context.

- `createLead` validates the referenced company/contact under the caller's
  policies, creates the lead, and maintains its `client` row in
  `crmClientRelationships`. It is used by the signed-in lead form, the Mail
  capture route and the external intake.
- `createLegalIntake` matches a contact by normalized e-mail (the explicit
  deduplication rule), links an organization only when one already exists by
  exact name, creates the lead with website source metadata, and links the
  client relationship. Free text from a public form never creates a company
  record, so a private person stays a contact without a dummy company.
- `convertLeadToOpportunity` creates the opportunity through
  `runtime.create()`, claims the lead with one conditional update in the same
  transaction, and copies the client relationship. A losing concurrent
  conversion rolls its opportunity back.
- `createOpportunity` is the shared path behind `POST /crmOpportunities/create`.

Every operation receives an explicit execution context:

- `{ kind: 'user', actorId, policies }` after a route resolved the signed-in
  user's business policies;
- `{ kind: 'system', source, ownerId, policies }` for a verified external
  source. It uses `SYSTEM_INTAKE_POLICIES`, a fixed set that may read what
  matching needs and create one lead plus its relationship; it has no update,
  delete or generic collection access. `SYSTEM_INTAKE_POLICIES` is never
  anonymous CRUD.

`SYSTEM_ACTOR` from `@nocobase/lifecycle` is an audit-only technical actor. It
is never authentication, and it is never a business record's `ownerId`;
system-created records belong to the configured `crmIntake.ownerId`.

## External route contract

`POST /api/crm/intake/legal`

The route is declared as `/crm/intake/legal` in
`server/routes/crm-intake.ts`; the runtime adds `/api` and the deployment base
path, so no host or prefix is hardcoded.

Headers:

| Header            | Meaning                                              |
| ----------------- | ---------------------------------------------------- |
| `X-CRM-Event-Id`  | Stable id of one submit, `[A-Za-z0-9._:-]{1,128}`.   |
| `X-CRM-Timestamp` | Unix milliseconds of the signed request, 13 digits.  |
| `X-CRM-Signature` | Hex HMAC-SHA256, optionally prefixed with `sha256=`. |

The signature is computed over the exact canonical string

```text
<timestamp>.<eventId>.<raw body bytes>
```

with the shared secret. The route verifies the signature on the raw bytes
before JSON parsing, compares it in constant time, and accepts the timestamp
only inside `crmIntake.timestampWindowSeconds` (default 300 s, both directions).
The body is capped by `crmIntake.maxBodyBytes` (default 32 KiB) and requests are
limited per client address by `crmIntake.rateLimitMax` /
`crmIntake.rateLimitWindowMs`.

Allowed JSON fields (a strict object, unknown fields are rejected):

```json
{
  "name": "string, 1..200",
  "email": "valid e-mail, max 255",
  "phone": "optional, max 64",
  "companyName": "optional, max 255",
  "subject": "string, 1..255",
  "message": "string, 1..5000",
  "requestedOutcome": "optional, 1..1000"
}
```

Responses:

| Status | Meaning                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------ |
| `201`  | New inquiry accepted; `{ data: { accepted: true } }`.                                                        |
| `200`  | Identical retry of an accepted event id; same safe body, no duplicate records.                               |
| `400`  | Invalid JSON, unknown field, wrong type or enum, or an invalid event id.                                     |
| `401`  | Missing, invalid or stale signature/timestamp.                                                               |
| `409`  | Same event id with a different payload hash, the event is still being processed, or a CRM business conflict. |
| `429`  | Rate limit exceeded; `Retry-After` is set.                                                                   |
| `413`  | Body over the configured limit.                                                                              |
| `503`  | The intake secret or owner is not configured; retry after configuration.                                     |
| `5xx`  | Transient failure; the source may retry the same event id.                                                   |

The response never reveals whether an e-mail address already exists in the
CRM. The raw body, e-mail, phone and inquiry text are not logged by the intake.

Configuration is the `crmIntake` section (`server/config/crm-intake.ts`),
settable through `CRM_INTAKE_*` environment variables; the secret is declared
secret and is never published to the browser.

## Idempotency, transactions and the outbox

- `runExternalIntakeReceipt` writes a durable receipt keyed by
  `(source, eventId)` with the SHA-256 of the raw payload, inside the same
  transaction as the lead, contact and relationship. A retry with the same
  payload replays the first result; a different payload is a conflict. Nothing
  relies on process memory.
- One `database.transaction()` covers the receipt, the business records and
  the outbox row. Every read and write uses the transaction connection; no
  repository from an external `DatabaseManager` is used inside it.
- The required owner notification is a pending `crmIntakeOutbox` row written in
  that same transaction. After the commit the route only dispatches a
  `JobExecutor` job. A failed dispatch, a crashed worker or a throwing delivery
  leaves the row pending for the scheduled sweep, and the job retries with the
  row as the durable state. The job payload is plain JSON (ids and metadata);
  the worker re-reads the row and the record. `afterCommit` is convenience, not
  guaranteed delivery.
- Expired receipts are pruned by the existing lifecycle sweep in bounded
  batches.

## Lifecycle identity and storage

`crmOpportunities` declares its stable `key`, `name`, positive `version`,
explicit `collection`, `definitionField` (`lifecycleDefinition`),
`versionField` (`lifecycleVersion`) and `stateField` (`stage`). A behavior
change needs a new version, never an in-place edit of a merged one. New
opportunities are created with `runtime.create()`, which writes the initial
state, the definition binding and the creation history; transitions on
existing records use `runtime.boundLifecycle()` and `runtime.fire()` with a
stable `requestId` for retries and `expect.version` for concurrent screens.
`stage` is never written through Repository or CRUD.

The migration `202612190001_create_crm_intake` adds the intake receipt and
outbox tables with their unique keys, and indexes the Lifecycle history and
effect-run lookup/retry columns. It is guarded, so a database that already
declares those indexes applies cleanly.

## Mail

Mail is an internal input channel: the existing Mail capture route calls the
shared lead operation. There is no second webhook and no duplicate NocoBase Mail
listener. An opportunity is created only after an employee explicitly
qualifies the lead.

## Verification

- `tests/server/crm-intake.test.ts`: unsigned/wrong/stale signature, exact-byte
  signature, replay, changed payload, allowlisted payload, size limit, contact
  matching, company linking, no fake company, transaction rollback, concurrent
  conversion, outbox retry/exhaustion and `afterCommit` failure.
- `tests/server/crm-intake-rate-limit.test.ts`: the 429 refusal happens before
  signature verification.
- `tests/server/crm-intake-provider.test.ts`: starting without Lifecycle tables
  warns and leaves effects idle instead of failing.
- `tests/database/crm-intake-migration.test.ts`: the new schema, its unique
  keys, rollback and reapply.
- Existing CRM suites cover the extracted lead/convert/opportunity routes.
