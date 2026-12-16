## Summary
Implements PM-7: Workflow Management pages with proper authz, company VAT enrichment forms with NIP lookup, backward-compatible migration, and tests.

## Changes
- Replaced `authz: 'unrestricted'` on workflow pages with read permission.
- Added NIP and VAT fields to Create/Edit Company forms with auto-lookup on blur.
- Added migration test for company VAT lookup.
- Fixed lint/typecheck errors.

## Verification
- `pnpm lint` passes.
- `tsc --noEmit` passes.
- `vitest` migration + lifecycle tests pass.
