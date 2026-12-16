---
name: nocobase-app-plugin-ai-data-privacy-guard
description: Integrate the AI Data Privacy Guard in a NocoBase 3 App — server-side field policies that redact or omit confidential CRM values before business AI agents or chat tools receive them, while authorized human CRUD keeps the original values. Use when an App must prove that no confidential database value crosses into model requests, tool results, chat history or audit logs.
metadata:
  short-description: Redact confidential fields before AI sees them
---

# AI Data Privacy Guard App Plugin

## Use this Skill when

An App gives business AI agents (runner CLI commands, native chat tools) read access to business records and must guarantee that confidential field values never reach a model. Do not use it to change human permissions: human authorization stays with `@nocobase/app-plugin-authorization`, and this plugin only narrows what an already-authorized AI caller receives.

## Public surfaces

- Server service: `aiDataPrivacyGuardServiceToken` from `@nocobase/app-plugin-ai-data-privacy-guard/server/tokens`. Call `sanitizeRecords({ collection, records, context })` with the real caller's user id, tool/agent identity and a correlation id. It throws `PrivacyGuardDeniedError` (safe message, no values) for unknown collections, unknown callers, unsupported values and audit-write failures. Never fall back to raw records on error.
- HTTP API under `/api/aiPrivacyGuard/`: `GET policies`, `POST policies`, `PUT policies/:id`, `DELETE policies/:id`, `GET auditEvents`, `POST testSanitize`. All require authentication and the settings item `aiPrivacyGuard.configuration` (`read` for reads/test, `configure` for writes).
- Client: the AI Data Privacy Guard settings page at System settings › AI (`/settings/ai-privacy-guard`), registered by the plugin's client routes. It checks the same settings item.
- OnlineAgent tool: `privacyGuardReadRecords` (scope `ai-privacy-guard`), registered through the Agents plugin's documented `registerTool`. It accepts only collection, optional id, limit and offset — never filters or sorts.
- Database: migration creates `aiPrivacyPolicies` and `aiPrivacyAuditEvents`; the seed inserts the App's default CRM classification once and never overwrites existing policies.

## Prerequisites

Register the plugin's `./server` entry in `server/plugins.ts` and its `./client` factory in `client/plugins.ts`. The Agents and Authorization plugins are peers: the tool registration is skipped when the Agents plugin is absent, and the settings item is skipped when Authorization is absent. Grant `aiPrivacyGuard.configuration` only to administrators who manage AI disclosure — never to `authenticated:*`.

## App workflow

1. In the App's agent-facing read routes, resolve the caller's authorization first (their own record/field policies), fetch with `withPolicy`, then pass rows through `sanitizeRecords` before responding. If the token is not registered, fail closed.
2. Classify every collection an agent may read: seed defaults cover the CRM collections; add policies for new collections before exposing them. Unclassified fields are omitted, unclassified collections are denied.
3. Never register a raw repository or SQL tool for chat agents. Use `privacyGuardReadRecords` or a tool that sanitizes through the service.
4. Test with synthetic canary values only (unique strings in email/phone/name-shaped fields): assert the canary is absent from agent responses, tool results, `testSanitize` output and audit events, and present in human reads.

## Ownership

The plugin owns policies, sanitization, audit rows and the settings page. The App owns which routes are agent-facing and its human authorization grants. Do not edit the plugin's tables from App code; use the service or API.

## Permissions and constraints

- Effective AI visibility is the intersection of caller authorization and AI policy. The guard never elevates access, including for administrators.
- Fields named like confidential data (PESEL, NIP, email, phone, token, API key, secret, password, IBAN/bank account, address, card, salary, contract) are always redacted for AI, even if a policy says `ALLOW`.
- Allowed free text is pattern-scanned for emails, IBANs, formatted NIP, 11-digit numbers and key-shaped tokens as a backstop; the allowlist policy is the boundary.
- A process with direct database credentials or database-file read access bypasses this plugin. Restrict those at the deployment level; distinguish business AI agents from Studio Coding/machine agents, which are trusted with source code.
- Knowledge and file retrieval are not exposed as AI tools by this plugin; do not grant them to agent API keys expecting field-policy protection.

## Verification

- `pnpm --filter @nocobase/app-plugin-ai-data-privacy-guard check` (lint, format, typecheck, tests, build).
- App integration: with synthetic data, an authorized human read via the human CRM routes shows original values while the agent route/tool shows `[REDACTED]` and no canary anywhere in the serialized response; anonymous API calls return 401, members without the settings grant return 403; a policy update changes the next agent read; audit events contain decisions and correlation ids but no values.
