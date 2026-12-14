# Studio-to-production deployment

## Current release gate

The Studio project and GitHub repository exist, but the checked Studio runner worktree contains only a README: there is no app `package.json`, source, or build artifact yet. The Studio Runner's `main` app registration points to the production NocoBase 3.0 app, but Coolify currently builds it from its internal `app-image-git` repository. The relationship between the CRM GitHub repo, the Studio App/environment, and that Coolify runtime still needs to be verified before an application release.

Verified target candidate:

- Coolify app `nocobase-v3-beta` (`qn1dpfiugjny1otkiubo7fiy`), `production`.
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
2. Ensure the CRM app source exists in `jtrtdhrst/nocobase-crm` and that the Studio deployment target is explicitly mapped to the intended production app.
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
8. Verify the deployed app-template version, login, API health, WebSocket, existing SQLite records, and representative Drive-backed files. Confirm the containers and both systemd user services recover after Ubuntu starts.

## Recovery

Keep the pre-deploy archive and its SHA. Before restore, stop every replica and preserve a separate backup of the current production state. Verify the selected archive with `backup verify`; restore only with the matching application release/configuration and the deployed v3 CLI. Afterward verify database and Drive status before restoring service. Never restore an archive into an unverified app/environment.
