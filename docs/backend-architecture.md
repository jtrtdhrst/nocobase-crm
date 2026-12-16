# Backend architecture

This document describes the application-owned server boundaries. It is intentionally about runtime behavior and data integrity, not the client presentation.

## Route composition

- `server/routes/index.ts` mounts the application's HTTP route modules.
- `server/routes/crm.ts` is the CRM composition root: it mounts authentication middleware, declares repository route policies, registers domain route modules, and installs the API error boundary.
- `server/routes/crm/leads.ts` owns lead creation/editing, Mail inbox capture, task linking, and lead decisions.
- `server/routes/crm/task-time.ts` owns task time totals and the private time-entry API, including its `trackTime` authorization boundary.
- `server/routes/crm/company-vat.ts` owns company creation, updates, VAT registry preview/refresh, and the associated VAT lifecycle orchestration.
- `server/routes/crm/shared.ts` contains shared authorization and repository-policy helpers, the common idempotency-header schema, and CRM OpenAPI response metadata.
- `server/routes/crm-agent.ts` is the separate API surface for agent callers; it must not be treated as an alternate path around CRM authorization or AI privacy policies.
- `server/routes/workflows.ts` owns the workflow-management HTTP API.

Keep domain-specific schemas and external-service translation close to the route module that owns the domain. Shared helpers belong in `shared.ts` only when more than one route module needs the same behavior.

## Authorization and mutation invariants

1. Resolve the caller's resource/action authorization before opening a business transaction.
2. Apply the returned repository policy to every read and write, including related-record checks.
3. For idempotent mutations, bind the key to the authenticated principal, operation and normalized input. On replay, re-check current authorization and record visibility before returning the stored result.
4. Keep multi-record business changes in one database transaction. A related-record visibility check must use the same transaction when it protects a write.
5. Server-generated fields may be added to a repository policy only for the specific write that owns them. Never expose internal lifecycle snapshots or VAT lookup bookkeeping in ordinary company reads.
6. Lifecycle state changes go through the lifecycle runtime. Do not write lifecycle-managed state or version columns directly from a route.

## Task time boundary

Task time entries are private user records. Their API requires the `trackTime` permission for both the task and time-entry repositories; list responses are scoped to a visible task, and the endpoints are explicitly opted out of agent reads. The totals endpoint first enumerates tasks visible under the caller's task policy and aggregates time only for those task IDs.

A new entry derives its duration on the server from the submitted timestamps and rejects intervals shorter than one second. The idempotency key is bound to the authenticated application user and task operation. Replay authorization checks that the original task remains visible. Keep the task visibility check and entry creation in the same transaction.

## Lead workflow boundary

The lead route module keeps lead-specific schemas and handlers together. Mail capture reads the message in the authenticated mailbox owner's context and accepts only a non-draft message that belongs to an inbox folder. A message is de-duplicated by its account/message identity, so retrying or racing captures does not create multiple leads for the same source message.

Task linking validates visibility of both the lead and task under their respective policies. It also rejects links that conflict with an existing lead, company, or opportunity relationship. Keep these checks in the transaction that performs the link.

Lead conversion and rejection are mutually exclusive terminal decisions. Both use the same conditional `undecidedLeadFilter`, which requires the lead to have neither a converted opportunity nor a rejection timestamp. Conversion creates the opportunity and writes the lead decision in the same transaction. Rejection uses the same predicate when writing `rejectedAt`. Do not replace these guarded writes with a read-then-write check: the predicate is what prevents concurrent decisions from both winning.

## Company VAT boundary

The company VAT route module owns the Polish NIP validation/normalization boundary, VAT registry error mapping, preview response projection, and lifecycle commands. The registry client remains in `server/providers/vat-registry.ts`; the lifecycle definition remains in `server/lifecycles/company-vat.ts`.

A company write and its lifecycle request are committed together. A change to NIP schedules a lookup or clears the VAT state in the same transaction. Registry errors are translated to stable CRM API error codes; upstream messages must not become an alternative response contract.

Manual company-field edits are tracked separately from registry-derived values. A later registry response must not overwrite fields the user has explicitly edited. Internal snapshots and the manual-field list stay server-only.

## Verification

Run the repository checks from the project root:

```sh
pnpm typecheck
pnpm test -- tests/server/crm-leads.test.ts tests/server/crm-mail-intake.test.ts tests/server/crm-task-time-entries.test.ts tests/server/company-vat.test.ts tests/server/company-vat-lifecycle.test.ts tests/server/vat-registry.test.ts
pnpm lint
pnpm format:check
```

The company VAT tests cover the route contract, lifecycle transitions, registry failure modes, retry behavior, stale responses, and manual-edit protection. A refactor of this boundary must preserve those tests rather than weakening their assertions.
