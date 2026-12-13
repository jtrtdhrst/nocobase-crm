# Environment and autostart

Last verified: 2026-12-13

## Ubuntu/WSL startup chain

- Ubuntu WSL 2 has systemd enabled (`/etc/wsl.conf`); default user is `milos`.
- `docker.service` and `containerd.service` are enabled. NocoBase, Studio, PostgreSQL, and Gitea containers use Docker restart policy `unless-stopped`.
- The `milos` systemd user manager has lingering enabled, so enabled user services can start without an interactive shell.
- User services:
  - `nocobase-runner.service` — the Studio runner. Its stale PID file once pointed to the unrelated root `dockerd` process; the file was removed only after verifying the PID, then the service was restarted. Current verification showed `registered:true`, `running:true`, three registered apps, and no warnings.
  - `nocobase-git-hooks.service` — Cloudflare connector for the Studio hostname. It invokes the existing Windows `cloudflared.exe` and reads `C:\Users\milos\.cloudflared\nocobase-git-hooks.yml`. The separate Pen tunnel is not managed by this unit.
- These services start when Ubuntu's systemd user manager starts. This does not itself configure Windows to launch the Ubuntu distribution at Windows sign-in.

Check service startup and registration:

```powershell
wsl.exe -d Ubuntu -u milos --exec /usr/bin/systemctl --user status nocobase-runner.service nocobase-git-hooks.service
wsl.exe -d Ubuntu -u milos --exec /usr/bin/loginctl show-user milos -p Linger
wsl.exe -d Ubuntu -u milos --exec /home/milos/.local/share/nocobase-runner/current/bin/nocobase-runner status --json
```

Check Docker and the Studio route:

```powershell
wsl.exe -d Ubuntu --exec /usr/bin/systemctl is-active docker
curl.exe -I http://127.0.0.1:13000/main/
curl.exe -I https://nocobase-git-hooks.kompaszbiorek.pl/main/
```

Do not print Runner process arguments, unit environment values, Cloudflare credentials, or full application config when troubleshooting.

## Studio

- Studio CE version: `1.0.0-beta.98`.
- Local URL: `http://127.0.0.1:13000/main/`.
- Public URL: `https://nocobase-git-hooks.kompaszbiorek.pl/main/`.
- The local and public Studio routes returned HTTP 200 after the Cloudflare user service was enabled; `/main/ws` connected successfully.
- Studio project `NocoBase CRM` has ID `402450693488640`. Its GitHub resource is `402585234178048`, repository `jtrtdhrst/nocobase-crm`, branch `main`.
- Runner registrations include `NocoBase Studio`, `NocoBase local app`, and `main`. The `main` registration points to `http://nocobase-v3-beta.localhost/main`.
- A browser login session is separate from the Runner registration. Do not store or document default credentials; sign in through the Studio UI and use managed secrets.

## Production NocoBase

- Coolify app: `nocobase-v3-beta`, UUID `qn1dpfiugjny1otkiubo7fiy`, environment `production`.
- Verified app-template version: `3.0.0-beta.0`; the internal `@nocobase/app-server` package version is `5.0.0-beta.17` and is not the app-template version.
- Internal URL: `http://nocobase-v3-beta.localhost/main`.
- Runtime status was `running:healthy`; the SQLite database and application storage are persistent Docker volumes.
- The app's current Coolify source is an internal `app-image-git` repository. A direct link between that deployment and `jtrtdhrst/nocobase-crm` has not been verified.
- Do not confuse it with Coolify app `nocobase-v3` (`4hsj1dwnjkg1cua6gi5djft2`), whose app-template is `1.0.0-beta.99` and whose purpose is purchase orders.
