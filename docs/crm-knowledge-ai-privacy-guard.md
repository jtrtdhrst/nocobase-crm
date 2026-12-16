# CRM Knowledge tab update — AI Data Privacy Guard

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it under the existing system documentation entry and update the PRD file with the PRD delta below.

## System documentation entry (add)

### AI Data Privacy Guard

Business AI agents must never receive confidential CRM values. The AI Data Privacy Guard plugin (`@nocobase/app-plugin-ai-data-privacy-guard`) enforces this on the server before any value reaches a model:

- Each collection field has an AI disclosure policy: `ALLOW` (visible to AI), `REDACT` (AI sees `[REDACTED]`), `PARTIAL_MASK` (only an approved suffix), or `OMIT` (hidden). Fields without a policy are hidden; a collection without any policy is refused entirely.
- By default, AI sees only ids, industry, website, contact title, opportunity stage/currency/dates, lead labels, and task status/dates. Names, emails, phones, addresses, amounts, titles of opportunities/leads, and task text are redacted for AI.
- Human screens are unchanged: people with CRM permission still see the original values. The guard only removes more for AI; it never grants extra access, not even to administrators' accounts.
- Agent reads through the CRM agent API and the guarded chat read tool are protected. There is no filter/sort access for AI, so restricted fields cannot be probed.
- Every guarded read is recorded in an audit list (who, which agent/tool, which collection, decision, time) without any business values.
- Administration: System settings › AI › AI Data Privacy Guard. Only administrators granted `aiPrivacyGuard.configuration` can view or change policies. Changes apply immediately.
- Security limit: an agent with a direct database password or direct read access to the database file can bypass the application. Business AI runtimes must not have either. Full details: `docs/ai-data-privacy-guard.md` in the repository.

## PRD delta (append to the PRD file in the Knowledge tab)

- New requirement: business AI agents receive only policy-allowed CRM fields; confidential values (names, contact data, addresses, financial amounts, free text) are redacted or omitted server-side before reaching any model, log, chat history or audit record.
- Default classification as shipped (see above); administrators can reclassify fields per collection, optionally per agent/tool.
- Acceptance: with synthetic data, an authorized person sees the original company name/email/phone while an AI agent read shows `[REDACTED]` for them and still shows industry; changing a policy changes the next AI read.
- Out of scope: protecting data from a process that holds direct database credentials or database-file access; that is prevented by restricting those credentials, not by this plugin.
