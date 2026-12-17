# Studio-to-production deployment

## Current release gate

The CRM app source now exists in this repository. The Studio Runner's `main` app registration points to the production NocoBase 3.0 app, but Coolify builds the production app from a git source with the dockerfile build pack (port 13000, health check `/main/api/healthz`). The physical production deploy switches that git source to this repository at the release tag, rebuilds, verifies, and then records the deployed release in Studio with `nb-studio release mark-production` — a record only; it never deploys by itself.

Verified target candidate:

- Coolify app `nocobase-v3-beta` (`qn1dpfiugjny1otkiubo7fiy`), `production`. For a CRM deploy its git source becomes `https://github.com/jtrtdhrst/nocobase-crm` at the release tag; the previous source `http://app-image-git/app-image-repo.git` branch `main` restores the template build.
- App-template version `3.0.0-beta.0`.
- Internal URL `http://nocobase-v3-beta.localhost/main`.
- SQLite database and local Drive files are persistent. Do not target `nocobase-v3` (`4hsj1dwnjkg1cua6gi5djft2`), which is app-template `1.0.0-beta.99` for purchase orders.

Do not deploy until the Studio project, exact application/environment, source repository, and full commit SHA are confirmed in the authenticated Studio workflow.

## Verified pre-deploy backup

An online backup was created in the production app's separate `/app/backups` volume on 2026-12-12:

- Archive: `/app/backups/nocobase-v3-predeploy-2026-12-12.tar.gz`
- SHA-256: `d32cb7b701ed408ae66815667254778067ef973d07644e1609a68dceddf2fbaa`
- `backup create`, `backup inspect`, and `backup verify --sha256 ...` all returned success; verification had no warnings.
- Manifest contains the main SQLite connection as a database dump and the configured local Drive as files; limitations and warnings were empty.

For future releases, use the deployed v3 CLI entry point and store archives only on the persistent backup mount:

```sh
node /app/dist/cli/index.js backup create --output /app/backups/nocobase-<timestamp>.tar.gz --json
node /app/dist/cli/index.js backup inspect /app/backups/nocobase-<timestamp>.tar.gz --json
node /app/dist/cli/index.js backup verify /app/backups/nocobase-<timestamp>.tar.gz --sha256 <sha256-from-create> --json
```

The archive is unencrypted and contains production data. Restrict its access and keep a protected off-host copy. The backup covers configured database connections and Drive files, not every ephemeral file under `/app/storage`.

## Release procedure

1. Sign in to Studio and confirm the App, environment, repository, and commit. Install/authenticate `nb-studio` using Studio's **Use Studio in your agent** flow; do not invent an install token or app ID.
2. Switch the Coolify app's git source to `https://github.com/jtrtdhrst/nocobase-crm` at the release tag — set the app's `git_branch` to the new tag name and trigger a rebuild (repository is public; dockerfile pack, port 13000, and health check unchanged). Tags are immutable: every release gets a new `v*` tag; never move an existing one. Keep the previous git source values for rollback.
3. Confirm the app-template version from `package.json`/the built `dist/package.json`; do not infer it from the internal `@nocobase/app-server` version.
4. Create and verify a fresh online backup as above.
5. Build the committed app source for the production platform:

   ```sh
   pnpm build --target linux-x64 --node-version 24 --tar
   ```

6. Inspect the archive, version, source commit, and required environment-variable names. Set secret values only through the managed credential flow.
7. Use the documented Studio release/deploy command for the confirmed App/environment and full source SHA. For a repository-backed release, the documented shape is:

   ```sh
   nb-studio deploy --app <confirmed-app-id> --repository jtrtdhrst/nocobase-crm --sha <full-commit-sha> --file storage/exports/dist.tar.gz --json
   ```

   Do not run this example until Studio authentication, app ID, environment, and repo mapping are verified.

8. Verify the deployed app-template version, login, API health, WebSocket, existing SQLite records, and representative Drive-backed files. Confirm the containers and both systemd user services recover after Ubuntu starts. After verification, record the release in Studio: `nb-studio release mark-production --project <project-id> --release <release-id> --note '<tag, sha, backup archive>'`.

## Recovery

Keep the pre-deploy archive and its SHA. Before restore, stop every replica and preserve a separate backup of the current production state. Verify the selected archive with `backup verify`; restore only with the matching application release/configuration and the deployed v3 CLI. Afterward verify database and Drive status before restoring service. Never restore an archive into an unverified app/environment.

## Execution model (2026-12-15)

The delivery pipeline is Issue → PR → CI → Review → Merge → Staging → Release → Production → Verification. Studio coordinates agents and records deployments; GitHub Actions executes builds and deploys; neither replaces the other. The binding execution rules for agents working in this repository live in [.agents/rules/execution-model.md](../.agents/rules/execution-model.md).

- Pull requests to `main` require the green `Test and build CRM` check (ruleset `protect-main`, 0 approvals). Studio branch rules wake the Lead Agent on failed checks, advance on passed checks, and route conflicts to agent repair.
- Push to `main` builds, tests, and deploys the exact commit to the Studio Test application (`crm`, environment `test`, public `/crm/`) when runtime files changed. Per-PR preview apps (`nocobase-crm-pr-<n>`) deploy from the generated preview workflow.
- A release is a `v*` tag on a verified `main` commit plus the artifact built from the same SHA. The production mapping above was verified and executed on 2026-12-15: Coolify deployment `feqfkjxuvc9k3av9j3cbue6y` finished healthy from tag `v1.1.0`, and Studio production mark `403335484014592` records archive release `98699fea-3f67-427e-9458-7b6f4a4ce3e5` (SHA `381dd8d8347e9b56eed5b4063ae2bc243987f9ab`). Each later release repeats steps 2 and 8 with a new `v*` tag: pushes to `main` deploy only to Test, never to production, and a tag alone deploys nothing until the Coolify app's `git_branch` is switched to it and rebuilt. The Releases hub tabs and this four-gate sequence are defined in [.agents/rules/execution-model.md](../.agents/rules/execution-model.md).

Known execution defects fixed on 2026-12-15: preview workflow post-cache failure on unchanged PRs; duplicate-column crash of migration `202612140002` against declaratively synced databases (now idempotent); stale Lead Agent first-choice agent pointing at a disabled agent.
