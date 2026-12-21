# Agent delivery quality

An agent change is done only when it is wired, tested and green in its PR.
A stub that satisfies a type or a screenshot is not a delivery.

- Wire behavior, not placeholders: never ship `onX={() => {}}`, `<span />`
  prop stubs or `void [unusedImport]` to silence a check. Implement the
  interaction (URL-driven tabs, search, pagination, refresh) or remove the
  prop and the surface.
- Async UI needs async assertions: after mounting a page that fetches, tests
  use `await screen.findBy*` or `waitFor`. A synchronous `getBy*` on fetched
  content is a race, and deleting the one `await` that failed is not a fix.
- An API response shape is a contract: when a handler changes what it
  returns (for example `{ data: record }` becoming `{ data: { record } }`),
  update every consumer and test in the same change. Search the repository
  for the old shape instead of fixing only the reported failure.
- Run affected tests locally before pushing. Pushes to `agent/**` also run lint, format, typecheck, unit/integration tests and an archive build on the pushed SHA; browser E2E and deploy steps stay off agent branches. Before opening or requesting review on a PR, confirm that exact pushed SHA is green. If it is red, fix and push a new SHA first. CI does not replace local checks.
- A PR is done only when every required check has completed successfully for
  the current PR revision. Record the SHA each check tested; after any branch
  update, all required checks must pass again. Pending, skipped, cancelled,
  missing, or stale results are not green.
- Runtime-changing PRs also need the Studio preview to deploy and its browser E2E to pass on the exact current head SHA. A failed, skipped, stale, or unavailable preview is not complete delivery. The current `protect-main` ruleset only requires `Test and build CRM`, so report the preview result separately and do not claim GitHub blocks a merge on it.
- When a check fails, record its name, head SHA, failing step, and log evidence. A failure outside the diff is not automatically pre-existing: rerun it once on the same SHA or compare it against the target SHA before classifying it. Keep the PR open until the cause is fixed or the check succeeds.
- Defect fixes need a regression test that fails before the fix and passes after it. Do not weaken a test to match broken output; change an assertion only when its old expectation was wrong, and explain why in the PR.
- Treat authentication and provider access failures (`toolAuth`, invalid API key, expired provider subscription, exhausted quota) and offline runners as infrastructure blockers, not code defects. Do not retry the same auth failure or route the same step to another agent using the same failed provider. Preserve the workspace, branch, pushed SHA and partial result; state the exact error, owner and resume condition. Resume only after access is restored and a read-only health check succeeds. Never change configured models or providers to bypass this blocker.
- Assign implementation only to an agent whose current description says it can write code. Use a different read-only agent for review; do not ask reviewers to implement or approve their own changes.
