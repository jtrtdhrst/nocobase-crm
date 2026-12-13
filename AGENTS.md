# NocoBase CRM agent instructions

## Product and repository

- Repository: `jtrtdhrst/nocobase-crm`; Studio project: `NocoBase CRM` (`402450693488640`).
- The intended runtime is NocoBase app-template 3.0. Verify the app release from `package.json` or the built app's `/app/dist/package.json` field `nocobase.defaultTemplateVersion`.
- Do not infer the product version from `@nocobase/app-server`; the NocoBase 3.0 beta line uses internal `@nocobase/app-server` 5.x packages.
- The production candidate is Coolify app `nocobase-v3-beta` (`qn1dpfiugjny1otkiubo7fiy`), template `3.0.0-beta.0`, currently reachable internally at `http://nocobase-v3-beta.localhost/main`. Its Runner `main` registration points to that URL. The direct association between this runtime and the GitHub CRM repo is not yet verified; treat that as a release blocker.
- Do not target Coolify app `4hsj1dwnjkg1cua6gi5djft2` (`nocobase-v3`): its app-template is `1.0.0-beta.99` and it is used for purchase orders.
- The checked Studio worktree currently contains only this README and no `package.json` or app source. Do not attempt to build or deploy until the CRM app source is present and linked to the intended Studio project.

## Studio-managed changes and Git

- For work initiated and managed by NocoBase Studio, use Studio's assigned worktree and its configured source-control/release lifecycle. Do not create a second manual branch or duplicate push/PR solely to repeat the Studio-managed delivery step.
- Do not overwrite or send an existing unsent Studio Ask-agent draft.
- For independent repository edits made outside Studio's managed flow, follow the active environment's repository-delivery requirements.
- Never put passwords, API keys, access tokens, private config, or backup archives in the repository. Use Studio's managed credential flow.

## Production safety gates

- Before a production change, verify the exact Studio App, environment, source repository, and full source commit. Do not select a target based only on a name.
- Create an online NocoBase backup and verify its SHA-256 before deploying. Preserve existing SQLite data and configured Drive files; do not edit the database or mounted production config directly.
- The production app uses SQLite at `/app/storage/database.sqlite` and persistent mounts at `/app/storage` and `/app/backups`. Backups are data-bearing and unencrypted; restrict their access.
- Do not claim a deploy is complete until the deployed app-template version, login, API, WebSocket, existing data, and Drive-backed files have been verified.
- The current verified pre-deploy archive and its verification details are recorded in `docs/deployment.md`.

## Build and operations

- Build only from a committed CRM app source with its template version verified. The documented Linux x64 / Node 24 archive command is `pnpm build --target linux-x64 --node-version 24 --tar`.
- Do not use `pnpm dev:default` from `/home/milos/nocobase-wsl-v3/source` as the CRM production source; that is the NocoBase Core source tree's development template.
- WSL systemd starts Docker; Docker and app containers are configured to restart automatically. The NocoBase Runner and Studio tunnel are user systemd services. See `docs/environment.md` for checks and safe recovery.
- If the Runner reports a PID conflict, verify the PID's executable and owner before removing only a confirmed stale Runner PID file. Never signal an unrelated process.
