# AI Data Privacy Guard

Server-side guard that keeps confidential CRM values out of business AI model requests, tool results, chat history and audit logs, while authorized humans keep seeing the original records.

Policies are an explicit allowlist per collection and field (`ALLOW`, `OMIT`, `REDACT`, `PARTIAL_MASK`), stored in `aiPrivacyPolicies`; unclassified fields are omitted and unclassified collections are denied. Sanitization is recursive over nested objects and arrays, re-applies the caller's own NocoBase authorization first (intersection, never elevation), force-redacts fields named like confidential data (PESEL, NIP, email, phone, tokens, bank accounts, addresses), and pattern-scans allowed free text as a backstop. Every guarded read writes a value-free audit row; if the audit cannot be written, the read is refused.

Register `./server` in the App's `server/plugins.ts` and `./client` in `client/plugins.ts`. Administration lives at System settings › AI › AI Data Privacy Guard (settings item `aiPrivacyGuard.configuration`, `read`/`configure`) with API routes under `/api/aiPrivacyGuard/`. The plugin also registers the guarded `privacyGuardReadRecords` OnlineAgent tool (scope `ai-privacy-guard`) when the Agents plugin is present.

In this repository, see `docs/ai-data-privacy-guard.md` for the trust-boundary map, coverage matrix, deployment and rollback.

Limit: a process with direct database credentials or database-file access bypasses any application-level guard; restrict those credentials at deployment.
