# Execution model: Studio, GitHub CI, environments

The delivery pipeline is Issue → PR → CI → Review → Merge → Staging → Release → Production → Verification. Studio coordinates agents and records deployments. GitHub Actions executes builds, tests, and deploys. Studio does not deploy production by itself, and Studio agents do not merge pull requests: the final merge is a human action. These rules describe how execution looks in this repository. [docs/deployment.md](../../docs/deployment.md) holds the release gate and the production recovery procedure.

## Native mechanisms map

| Stage                                                                               | Native mechanism                                                                                                                                                                                                                                                                                                                                                        | Configured where                            |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Wake agent on failed required checks, advance on passed checks, repair PR conflicts | Studio branch rules on GitHub resource `402585234178048`: `wakeOnChecks`, `wakeOnChecksPassed`, `wakeOnConflict` all true                                                                                                                                                                                                                                               | `nb-studio git resource get/update`         |
| Code-host CI, CI build for preview                                                  | `checksSource: host`, `previewBuildMode: ci`                                                                                                                                                                                                                                                                                                                            | same resource                               |
| Required checks block merge                                                         | GitHub ruleset `protect-main` currently requires only `Test and build CRM`; preview E2E is a delivery policy but is not yet a branch-protection check                                                                                                                                                                                                                   | GitHub repo rulesets                        |
| Informational checks                                                                | Studio `referenceChecks` never wake agents and never block merging; leave empty unless a check is purely informational                                                                                                                                                                                                                                                  | same resource                               |
| PR preview deploy and browser E2E                                                   | `pull_request_target` workflow uses trusted base-branch YAML; unprivileged build checks out exact PR SHA, isolated deploy job uses the repo CI key without PR checkout, trusted base tests run against app `nocobase-crm-pr-<n>` in `preview`                                                                                                                           | GitHub Actions + Studio CI setup            |
| Staging deploy                                                                      | Push to `main` runs `.github/workflows/nb-studio-crm-test.yml`: `Test and build CRM` (typecheck, test, build `--tar`), then `Deploy CRM to Test` deploys `storage/exports/dist.tar.gz` to app `crm`, environment `test`, only when runtime files changed                                                                                                                | GitHub Actions + `nb-studio deploy`         |
| Lead Agent model routing                                                            | First-choice enabled agent, fallback after 120 s, delegation queue timeout 600 s                                                                                                                                                                                                                                                                                        | `nb-studio project-manager get/update`      |
| Runner diagnosis                                                                    | `nocobase-runner status/logs --run <run-id>`; a stuck worker is stopped by server-side release, never by killing the worker process                                                                                                                                                                                                                                     | WSL runner (`~/.local/bin/nocobase-runner`) |
| Release                                                                             | `v*` tag on a verified `main` commit and the artifact built from the same SHA (CI artifact `crm-test-<sha>`, retention 1 day, or local `pnpm build --target linux-x64 --node-version 24 --tar`)                                                                                                                                                                         | git tags + GitHub Actions                   |
| Production                                                                          | Coolify app `nocobase-v3-beta` rebuilds from git source `https://github.com/jtrtdhrst/nocobase-crm` at the release tag (dockerfile build pack, port 13000, health check `/main/api/healthz`). After verification, record the deployed release with `nb-studio release mark-production`; recording marks the release as production in Studio and never deploys by itself | Coolify + `nb-studio release`               |

The required context runs repository lint, changed-file formatting checks,
typecheck, unit/integration tests, two browser E2E flows and the deployment
build.

## Environments

- `preview`: one app per pull request (`nocobase-crm-pr-<n>`).
- `test` (staging): app `crm`, public path `/crm/` through the Cloudflare tunnel.
- `production`: Coolify app `nocobase-v3-beta` (`qn1dpfiugjny1otkiubo7fiy`), external to Studio. No Studio production app/environment exists by design; the release record is the production mark on the deployed release, not a hosted app.

## Execution rules

1. Use native mechanisms first: Studio CLI (`nb-studio git resource`, `project-manager`, `build ci`, `deploy`), the `nb` CLI for app runtimes, and GitHub rulesets/workflows. Do not add custom watchdog, retry, or polling services for stages the platform already covers.
2. Never edit NocoBase Studio or framework core source, `node_modules`, or install directories. Application-owned source in this repository is editable, including app migrations and app workflows.
3. Every change lands as branch → PR → green required check → merge. Direct pushes to `main` are blocked by the `protect-main` ruleset.
4. Migrations are immutable once merged; every correction is a new migration (see Database in AGENTS.md). A migration that adds a column must first check physical column existence through the native `MigrationContext` (`builder` plus `connection.client()` raw introspection per dialect; `@nocobase/db` 1.0.0-beta.33 exposes no sequelize handle). Declaratively synced databases can already contain the column without a migration-history record.
5. Generated workflow files changed by hand carry a provenance header comment. On Studio upgrades, regenerate natively with `nb-studio build ci workflows`, diff against the committed file, and adopt the generated content when it covers the same stages. Known hand adaptations: the Test workflow was adapted from the generated `build/pristine-template` file to trigger on `main` push and pull requests (PR #12); the preview workflow `setup-node` pnpm cache was removed because its post-save step failed unchanged-path PRs (run 49564922929, PR #13).
6. Verify a deployment by deployment-id change, runtime state `running`, no pending deployment, no missing variables, and the public route returning HTTP 200 — never by job success alone. A failed deployment never becomes current; the previous deployment stays live.
7. Secrets stay in managed flows: the Studio CI key is the GitHub repo secret `NB_STUDIO_API_KEY` (managed via `nb-studio build ci`). PR preview E2E credentials must be disposable, least-privileged accounts and are consumed only by trusted base-branch test code. Never commit secrets, `.env` values, or backup archives.
8. Updates use native channels: Studio by `docker compose pull` of `STUDIO_IMAGE` in `~/.nocobase-studio` after a static backup (stop `studio` and `net`, `pg_dump` from the postgres container, tar `data/studio`); `nb-studio update` for the served CLI version; `nocobase-runner update --check --server <studio-url>` before any runner update. `nb self update` is blocked for package-local installs — report the blocker from `nb self check --json` output instead of substituting another install silently.

## Known defects and watch items

- Duplicate-column migration crash (Test deployment failed 2026-12-15): `build/pristine-template` synced `expected_close_date` declaratively, then migration `202612140002` on `main` failed adding it again. The migration now guards on physical existence.
- Preview workflow post-cache failure on unchanged-path PRs: `cache: pnpm` removed from the `setup-node` step.
- Stale Lead Agent first choice pointed at a disabled agent (2026-12-15); fixed with `nb-studio project-manager update` to enabled agents only. First choice and fallback must always be enabled agents.
- Zombie runner run `403321221283840`: worker silent since 2026-12-15T13:49:11Z with an expired git credential. The native stop path is server-side release (precedent: run `403325528834050` released by the server).
- Test database drift: the Test app schema reflects declarative sync from `build/pristine-template`, not the `main` migration history. Treat Test as a runtime environment, not as proof of migration history.
- PR preview publisher mismatch (run 50819738798): adding repository/SHA metadata did not fix the error. Studio CLI help states CI previews require the repository's CI key and CI build mode. The separate `NB_STUDIO_PREVIEW_API_KEY` is not accepted. Do not expose the repository CI key to a `pull_request` workflow, because PR-controlled workflow YAML could disclose it. The preview workflow has been changed to `pull_request_target`, with no PR checkout in deploy and base-branch tests in E2E; it cannot be verified from this PR until that trusted workflow definition is on the default branch. The current ruleset also does not require the preview check.

## Agent execution snapshot (2026-12-21)

The Studio report for the previous seven days returned 798 runs, 82.7% success,
43.5% rework, 20.0 runs per issue and a 3.5-second median queue wait. Rework is
Studio's rework metric; it is not a measured percentage of invalid code. The
report does not support a claim that more than half of runs delivered bad code.

Recent failed-run records include `toolAuth` for an invalid API key and an
expired provider subscription. These runs failed before producing code, so
classify them as provider-access blockers. Do not retry the same failure or
route it to another agent using the same provider. Preserve partial work and
resume only after an authorized person restores access and a read-only health
check succeeds.

The current Studio roles are Subq as the code implementer and Iceman as an
independent read-only reviewer. Project-manager principles now state those
roles and the hard stop for provider authentication failures. Existing model,
provider, effort and agent assignments remain unchanged.
