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
- Run the affected test files locally before pushing. CI is the verification
  gate, not the first signal that the change is broken.
- A PR is done when all of its checks are green (test, typecheck, lint,
  build and any configured preview deploy). Leave no failing check behind.
- Do not weaken a test to match broken output. Fix the product code; change
  an assertion only when the old expectation was wrong, and say why in the
  PR.

## Systemic prevention for repeat failures

- New signed-in page: add its `authz` declaration in `client/routes.ts` and
  update the pinned list in `tests/client/client-routes.test.ts` in the same
  change. A page that needs no grant uses `authz: 'skip'` deliberately and
  appears in the list as `authorizedAs: null`.
- New application-owned GET API route: declare agent access in the route
  metadata in the same change, so `findApiRoutesMissingAgentAccess` stays empty.
- Line endings: `.gitattributes` enforces LF. Do not commit CRLF; run checks
  on a Linux/CI checkout before claiming green.
- Preview deploy failures (5xx, CLI download): treat as environment blockers,
  not code changes. Do not edit application code to chase them.
- Zombie runner: release server-side and refresh git credentials; never kill
  the worker process.
- Long-running checks: use the sharded CI workflow (PR #8) instead of local
  full-suite runs as the merge gate.
