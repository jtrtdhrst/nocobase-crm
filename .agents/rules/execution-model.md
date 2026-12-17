# Execution model: Studio, GitHub CI, environments

The delivery pipeline is Issue → PR → CI → Review → Merge → Staging → Release → Production → Verification. Studio coordinates agents and records deployments. GitHub Actions executes builds, tests, and deploys. Studio does not deploy production by itself, and Studio agents do not merge pull requests: the final merge is a human action. These rules describe how execution looks in this repository. [docs/deployment.md](../../docs/deployment.md) holds the release gate and the production recovery procedure.

## Native mechanisms map

| Stage | Native mechanism | Configured where |
| --- | --- | --- |
| Wake agent on failed required checks, advance on passed checks, repair PR conflicts | Studio branch rules on GitHub resource `402585234178048`: `wakeOnChecks`, `wakeOnChecksPassed`, `wakeOnConflict` all true | `nb-studio git resource get/update` |
| Code-host CI, CI build for preview | `checksSource: host`, `previewBuildMode: ci` | same resource |
| Required checks block merge | GitHub ruleset `protect-main` requires context `Test and build CRM` (GitHub Actions integration), 0 approvals | GitHub repo rulesets |
| Informational checks | Studio `referenceChecks` never wake agents and never block merging; leave empty unless a check is purely informational | same resource |
| PR preview deploy | Generated workflow `.github/workflows/nb-studio-nocobase-crm-preview.yml`, app `nocobase-crm-pr-<n>`, environment `preview` | Studio CI setup (`nb-studio build ci`) |
| Staging deploy | Push to `main` runs `.github/workflows/nb-studio-crm-test.yml`: `Test and build CRM` (typecheck, test, build `--tar`), then `Deploy CRM to Test` deploys `storage/exports/dist.tar.gz` to app `crm`, environment `test`, only when runtime files changed | GitHub Actions + `nb-studio deploy` |
| Lead Agent model routing | First-choice enabled agent, fallback after 120 s, delegation queue timeout 600 s | `nb-studio project-manager get/update` |
| Runner diagnosis | `nocobase-runner status/logs --run <run-id>`; a stuck worker is stopped by server-side release, never by killing the worker process | WSL runner (`~/.local/bin/nocobase-runner`) |
| Release | `v*` tag on a verified `main` commit and the artifact built from the same SHA (CI artifact `crm-test-<sha>`, retention 1 day, or local `pnpm build --target linux-x64 --node-version 24 --tar`) | git tags + GitHub Actions |
| Production | Coolify app `nocobase-v3-beta` builds git source `https://github.com/jtrtdhrst/nocobase-crm` at its configured `git_branch`, which carries the release tag name (currently `v1.1.0`; dockerfile build pack, port 13000, health check `/main/api/healthz`). A new release reaches production only when that value is switched to the new tag and a rebuild is triggered — pushes to `main` never deploy there by themselves. After verification, record the deployed archive release with `nb-studio release mark-production`; recording marks the release as production in Studio and never deploys by itself | Coolify + `nb-studio release` |

## Environments

- `preview`: one app per pull request (`nocobase-crm-pr-<n>`).
- `test` (staging): app `crm`, public path `/crm/` through the Cloudflare tunnel.
- `production`: Coolify app `nocobase-v3-beta` (`qn1dpfiugjny1otkiubo7fiy`), external to Studio. No Studio production app/environment exists by design; the release record is the production mark on the deployed release, not a hosted app.

## Releases hub: what the tabs count, and the production gate

Studio's Releases hub (`nb-studio release hub-counts`, `release pipeline`) puts four stages side by side; a change appears in a later tab only after the earlier gate completes:

| Hub tab | Counts | Advances only when |
| --- | --- | --- |
| Previews | Open pull requests with a preview app (`nocobase-crm-pr-<n>`, deleted once the PR is merged or closed) | A PR is opened. A preview proves nothing about staging or production |
| Staging environments | Studio Test apps (`crm` in `test`, public path `/crm/`) | A push to `main` with runtime changes passes `Test and build CRM` and deploys the exact commit |
| Releases | Tag versions on the confirmed release line (branch `main`, pattern `v*`) | A `v*` tag is placed on a verified `main` commit. A tag deploys nothing by itself |
| Pending release | Two distinct lists the CLI reports separately: merged-PR tasks awaiting a tag (`studio deploys pending-version-tasks list`) and finished issues not in production (`release unreleased`) | A merged PR appears as a pending task and clears when its tag is placed; a finished issue clears only after `mark-production` |

Production gate for any change, in order: (1) a human merges the PR to `main` — Studio agents never merge; (2) the `main` push deploys that SHA to Test; (3) a new `v*` tag on the verified `main` SHA creates the tag version; (4) Coolify: switch `nocobase-v3-beta` `git_branch` to the new tag, rebuild, verify (fresh backup, `/main/api/healthz`, login, representative routes), then `nb-studio release mark-production --project <id> --release <archive-release-id>`. Skipping any gate leaves production unchanged: an open PR is visible only under Previews, a merged-but-untagged PR only under Pending release, and a tagged-but-not-rebuilt release only under Releases.

Verified state 2026-12-15: production mark `403335484014592` on archive release `98699fea-3f67-427e-9458-7b6f4a4ce3e5` (SHA `381dd8d8347e9b56eed5b4063ae2bc243987f9ab`, tag `v1.1.0`, Coolify deployment `feqfkjxuvc9k3av9j3cbue6y`); Test app `crm` runs the same SHA. PR #11 (`agent/PM-5`, Leads Inbox) was open with green checks and a live preview, so none of its files existed in `v1.1.0` — its absence from production was the gate working, not a deploy failure.

## Execution rules

1. Use native mechanisms first: Studio CLI (`nb-studio git resource`, `project-manager`, `build ci`, `deploy`), the `nb` CLI for app runtimes, and GitHub rulesets/workflows. Do not add custom watchdog, retry, or polling services for stages the platform already covers.
2. Never edit NocoBase Studio or framework core source, `node_modules`, or install directories. Application-owned source in this repository is editable, including app migrations and app workflows.
3. Every change lands as branch → PR → green required check → merge. Direct pushes to `main` are blocked by the `protect-main` ruleset.
4. Migrations are immutable once merged; every correction is a new migration (see Database in AGENTS.md). A migration that adds a column must first check physical column existence through the native `MigrationContext` (`builder` plus `connection.client()` raw introspection per dialect; `@nocobase/db` 1.0.0-beta.33 exposes no sequelize handle). Declaratively synced databases can already contain the column without a migration-history record.
5. Generated workflow files changed by hand carry a provenance header comment. On Studio upgrades, regenerate natively with `nb-studio build ci workflows`, diff against the committed file, and adopt the generated content when it covers the same stages. Known hand adaptations: the Test workflow was adapted from the generated `build/pristine-template` file to trigger on `main` push and pull requests (PR #12); the preview workflow `setup-node` pnpm cache was removed because its post-save step failed unchanged-path PRs (run 49564922929, PR #13).
6. Verify a deployment by deployment-id change, runtime state `running`, no pending deployment, no missing variables, and the public route returning HTTP 200 — never by job success alone. A failed deployment never becomes current; the previous deployment stays live.
7. Secrets stay in managed flows: the Studio CI key is the GitHub repo secret `NB_STUDIO_API_KEY` (managed via `nb-studio build ci`). Never commit secrets, `.env` values, or backup archives.
8. Updates use native channels: Studio by `docker compose pull` of `STUDIO_IMAGE` in `~/.nocobase-studio` after a static backup (stop `studio` and `net`, `pg_dump` from the postgres container, tar `data/studio`); `nb-studio update` for the served CLI version; `nocobase-runner update --check --server <studio-url>` before any runner update. `nb self update` is blocked for package-local installs — report the blocker from `nb self check --json` output instead of substituting another install silently.

## Known defects and watch items

- Duplicate-column migration crash (Test deployment failed 2026-12-15): `build/pristine-template` synced `expected_close_date` declaratively, then migration `202612140002` on `main` failed adding it again. The migration now guards on physical existence.
- Preview workflow post-cache failure on unchanged-path PRs: `cache: pnpm` removed from the `setup-node` step.
- Stale Lead Agent first choice pointed at a disabled agent (2026-12-15); fixed with `nb-studio project-manager update` to enabled agents only. First choice and fallback must always be enabled agents.
- Zombie runner run `403321221283840`: worker silent since 2026-12-15T13:49:11Z with an expired git credential. The native stop path is server-side release (precedent: run `403325528834050` released by the server).
- Test database drift: the Test app schema reflects declarative sync from `build/pristine-template`, not the `main` migration history. Treat Test as a runtime environment, not as proof of migration history.
- Git resource webhook unhealthy (verified 2026-12-15): `webhookHealthy: false`, no recorded deliveries; Studio polls the repository every 60 s (`pollSeconds: 60`) and state stays fresh through polling. Restore the connection webhook through the native GitHub connection settings when it is next touched; do not add a custom poller.
