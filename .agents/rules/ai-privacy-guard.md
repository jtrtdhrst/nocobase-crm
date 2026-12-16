# AI Data Privacy Guard

Agent-facing CRM reads (`/api/crmAgent/*` list/detail and the `privacyGuardReadRecords` chat tool) are sanitized by `@nocobase/app-plugin-ai-data-privacy-guard` before any value reaches a model. Human routes under `/api/crm*` are unchanged and remain the only place original confidential values are returned.

- Policies live in the `aiPrivacyPolicies` table (collection, dotted field path, `ALLOW`/`OMIT`/`REDACT`/`PARTIAL_MASK`, optional agent/tool scope). Default is deny: unclassified fields are omitted, unclassified collections are refused. Administer them in System settings › AI › AI Data Privacy Guard (settings item `aiPrivacyGuard.configuration`); never grant it to `authenticated:*`.
- Do not add raw repository/SQL tools for agents. New agent read routes must resolve the caller's authorization first, then pass rows through `aiDataPrivacyGuardServiceToken.sanitizeRecords`, and fail closed when the guard is absent. Create/update/delete agent routes return only `{ id }`.
- The guard is an application-boundary control only: direct database credentials or SQLite file access bypass it. Keep business AI runtimes away from both; Studio Coding agents are a separate, trusted class.
- Full map, coverage matrix, deployment and rollback: `docs/ai-data-privacy-guard.md`. CRM Knowledge tab entry text: `docs/crm-knowledge-ai-privacy-guard.md` (add to `/crm/knowledge` when a session for the deployed CRM app is available).
