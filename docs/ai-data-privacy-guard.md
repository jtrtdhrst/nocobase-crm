# AI Data Privacy Guard — trust boundary, coverage and operations

The plugin `@nocobase/app-plugin-ai-data-privacy-guard` (`packages/app-plugin-ai-data-privacy-guard/`) prevents confidential CRM values from reaching a business AI model. It works server-side: an explicit allowlist policy decides, per collection and field, whether an AI caller sees the value unchanged (`ALLOW`), sees `[REDACTED]` (`REDACT`), sees a masked value (`PARTIAL_MASK`, only an approved suffix), or does not see the field at all (`OMIT`, the default for anything unclassified). Authorized human screens are unchanged: the guard narrows the caller's existing NocoBase authorization, it never widens it, and it never rewrites stored data.

## Real environment found (2026-12-16)

- Application: NocoBase CRM 3.0.0-beta.1 template, SQLite main database (`database.sqlite`), managed migrations.
- Plugins relevant here: Agents 2.0.0-beta.29, Authorization 1.0.0-beta.46, Knowledge 0.1.0-beta.29, File, Mail, Database Explorer, API Keys, Users — all registered in `client/plugins.ts` / `server/plugins.ts`.
- Business AI data paths found in this application:
  1. Runner/Coding agents through the application CLI into `POST/GET/PATCH/DELETE /api/crmAgent/{companies,contacts,opportunities,tasks}`, gated by the Agents plugin action gate (`server/providers/cli-action-gate.ts`) and the caller's own CRM permissions. List/detail reads returned raw rows.
  2. Native OnlineAgent chat (Agents plugin): business tools register through `OnlineAgentConfigurator.registerTool`. This application registered **no** business tool before this change, so native chat had only the plugin's sandbox/skill tools, which reach data through the same application CLI and its action gate.
  3. Page context / UI context sent to chat models by the Agents plugin. This application registers no context resolver that reads CRM records.
  4. Knowledge retrieval (Knowledge plugin) and file attachments (Agents/File plugins): no business-AI tool exposes them in this application; their APIs require the caller's own authorization.
  5. Human CRUD under `/api/crm*` and `/api/crmCompanies/*` etc. — not an AI boundary, and left byte-for-byte unchanged.
- Studio Coding/machine agents (this delivery workflow) are a different trust class from business AI agents: they act through the Studio CLI bounded by the requesting person's identity. They can read **source code**, which is why this guard protects runtime business data at the server API, not the repository. An agent holding a direct database password or shell access to the database file can bypass any application-level guard; that access must be denied at the database account/filesystem level (see Limitations).

## What the guard enforces

- Default DENY: a collection with no enabled policy is refused; a field with no policy is omitted; nested objects/arrays are classified by dotted path policy (`relation.nestedField`) and unclassified nested content is redacted whole. Unknown collections, unknown callers, unsupported value types and sanitization failures all fail closed with a safe `AI_PRIVACY_DENIED` error that carries no business value.
- Field names denoting confidential data (PESEL, NIP, email, phone, token, API key, secret, password, IBAN/bank account, address, card, salary, contract) can never be `ALLOW`ed, even by an administrator policy — they are always redacted for AI.
- Defense in depth inside allowed free text: email addresses, IBAN-shaped numbers, formatted Polish NIP, 11-digit numbers (PESEL-shaped), `sk-…` keys and `Bearer …` tokens are replaced with `[REDACTED]` before the value leaves the server. Pattern matching is a backstop, never the boundary: the allowlist is.
- Intersection, never elevation: `crmAgent` reads and the `privacyGuardReadRecords` OnlineAgent tool first require the caller's real CRM `view` authorization (record scope and field grants via `withPolicy`); the guard then removes or redacts more. An administrator's own account gets no extra AI visibility.
- No reversible tokenization or pseudonymization: redacted values are gone, not encoded. IDs that an administrator explicitly `ALLOW`s are plain IDs.
- Audit: every guarded read writes one row to `aiPrivacyAuditEvents` with actor, agent/tool, collection, decision (`sanitized`/`denied`), field count, timestamp and correlation ID — never a business value. If the audit write fails, the read is refused.
- Agent scoping: the OnlineAgent tool context does not expose an agent identity, so policies scoped to an `agentId` cannot match chat reads today; agent-scoped rules are effectively admin-API/tool-scoped (`toolId`) for the registered `privacyGuardReadRecords` tool. The provider reads `context.agent`/`context.agentId` defensively if a future runtime exposes them. Do not rely on agent-scoped rules for chat isolation until the runtime exposes identity.
- Metadata minimization: guarded read paths forward only `records` to the model. `summary` and `correlationId` stay server-side (audit). Errors on AI read paths are converted to a single safe `AI_PRIVACY_DENIED` message; no raw database/authorization detail reaches the model runtime, logs or traces.
- Policy intersection: a more specific (agent/tool) policy may tighten a global rule but never lifts a more restrictive global decision (global `REDACT`/`OMIT` wins over agent/tool `ALLOW`/`PARTIAL_MASK`).
- The read tool accepts no filter or sort parameters, so AI callers cannot oracle restricted fields through sorting/filtering/counts. `crmAgent` list accepts only `limit`/`offset` for the same reason. Create/update/delete agent routes already returned only `{ id }` and stay that way.

## Coverage matrix

| AI-accessible path                                                             | Protection                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/crmAgent/{companies,contacts,opportunities,tasks}` (list)            | Guarded: caller CRM authorization, then policy sanitization; fail-closed if plugin unregistered                                                                                                                   |
| `GET /api/crmAgent/{entity}/:id` (detail)                                      | Guarded as above                                                                                                                                                                                                  |
| `POST/PATCH/DELETE /api/crmAgent/*`                                            | Returns only `{ id }`; raw input is never echoed (unchanged)                                                                                                                                                      |
| Native chat business tool `privacyGuardReadRecords` (scope `ai-privacy-guard`) | Registered via documented `registerTool`; caller authorization from tool context, then sanitization; unknown collection denied; no filter/sort                                                                    |
| Native chat sandbox bash/skills                                                | Reach data only through the application CLI → `crmAgent` routes + action gate, i.e. the guarded paths above. Sandbox filesystem access to the live SQLite file is **not** covered by the plugin (see Limitations) |
| Runner/Coding (Studio) agents                                                  | Different trust class; bounded by Studio CLI identity, not by this plugin. They can read repository source                                                                                                        |
| Knowledge retrieval APIs                                                       | No AI tool registered; callers need their own authorization. Do not grant knowledge access to agent API keys                                                                                                      |
| File/chat attachments                                                          | User-selected per conversation by the Agents plugin; not a database read path. Content a user attaches is the user's choice                                                                                       |
| Human CRUD `/api/crm*`, `/api/crmCompanies/*`                                  | Unchanged by design; still fully authorization-checked                                                                                                                                                            |
| Direct SQL / arbitrary Repository access                                       | No such tool is registered; unknown collections fail closed. Direct database credentials bypass the app entirely (see Limitations)                                                                                |
| Errors, logs, audit                                                            | Safe structured errors; audit rows contain no values; tool errors carry no business data                                                                                                                          |

## Seeded default classification (CRM)

`ALLOW`: ids, `industry`, `website`, contact `title`, opportunity `stage`/`currency`/`expectedCloseDate`/`lifecycleVersion`, lead `labels`, task `status`/`dueAt` and relation ids. `REDACT`: company/contact names, emails, phones, addresses, opportunity titles and amounts, lead titles and mail senders, task subjects and descriptions. Everything else is omitted until an administrator classifies it in System settings › AI › AI Data Privacy Guard.

## Administration

System settings › AI › **AI Data Privacy Guard** (`/settings/ai-privacy-guard`) lists policies, adds/removes them (collection, field, action; optional agent/tool scoping via the API), runs sanitization against a synthetic JSON record, and shows recent audit events. The settings item `aiPrivacyGuard.configuration` separates `read` from `configure`; the page checks `read`, every mutating API call checks `configure`. Anonymous callers get 401, signed-in users without the grant get 403. Policy changes take effect on the next request (no restart; policies are read from the database per request).

API (all under `/api/aiPrivacyGuard/`, authenticated + settings-authorized): `GET policies`, `POST policies`, `PUT policies/:id`, `DELETE policies/:id`, `GET auditEvents`, `POST testSanitize`.

## Deployment and rollback

1. Merge the pull request; the application build includes `packages/app-plugin-ai-data-privacy-guard` (private workspace package, registered in `client/plugins.ts` and `server/plugins.ts`).
2. Deploy with the normal application release. On first start, migration `202612160001_create_ai_privacy_guard` creates `aiPrivacyPolicies` and `aiPrivacyAuditEvents`, and seed `202612160002_seed_ai_privacy_policies` inserts the default CRM classification (skipped if policies already exist).
3. Grant `aiPrivacyGuard.configuration` (`read`, and `configure` for editors) only to administrators who manage AI disclosure. Grant nothing to `authenticated:*`.
4. Verify with synthetic data only: create a test company with a canary email, read it through `crmAgent` (expect `[REDACTED]`, no canary) and through the human CRM list (expect the real email).

Rollback: revert the deployment to the previous revision. The two plugin tables are inert without the plugin; agent reads then behave as before the guard existed. To roll back only the guard while keeping the release, unregister the plugin from `server/plugins.ts`/`client/plugins.ts` — but `crmAgent` reads fail closed (403 `AI_PRIVACY_DENIED`) while the plugin is absent, by design. Dropping the tables is a manual database operation; no automatic downgrade deletes policies or audit rows.

## Limitations (explicit)

- An AI agent (or any process) with a direct database password, or shell/filesystem access to the SQLite database file with read permission, bypasses this plugin. Restrict the database account and file permissions so business AI runtimes cannot read the database directly; the plugin protects the server API boundary, which is the only boundary an application plugin can honestly protect.
- Studio Coding/machine agents are trusted with source code by design and are not constrained by this plugin; keep business data out of the repository.
- Knowledge/file content a person attaches or grants to a caller is outside database-field policy; no AI retrieval tool is registered for them here.
- `PARTIAL_MASK` suffixes and `ALLOW` decisions are administrator judgements: an allowed field can still contain secrets in free text beyond the built-in patterns. Classify conservatively.
- A model request payload is only as safe as every tool registered in the same chat scope. Register business tools only through the guarded service; do not add raw repository tools.

## Verification performed

- `pnpm --filter @nocobase/app-plugin-ai-data-privacy-guard check` — lint, format, typecheck, 18 tests, build: pass.
- `pnpm exec vitest run tests/server/ai-privacy-guard.test.ts tests/server/crm-agent.test.ts` — pass: agent reads contain no canary email/phone/name, human reads keep the email, anonymous 401, member without grant 403, policy change affects the next read, audit contains no values.
