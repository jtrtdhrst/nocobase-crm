# NocoBase CRM

NocoBase 3.0.0-beta.1 application source for the `NocoBase CRM` Studio project.

## Documentation

- [System architecture](docs/system-architecture.md) — how the client, server,
  database, CRM modules, access control, AI boundary and CI fit together, with
  source paths for every claim.
- [Product requirements and CRM modules](docs/crm-prd.md) — the goal, users,
  scope and functional requirements of the CRM.
- [Deployment](docs/deployment.md) — the release procedure, the verified target
  and the release gate.

## Requirements

- Node.js 24+
- pnpm 11.28.5

## Local development

```sh
pnpm install
pnpm nocobase config init --dialect sqlite
pnpm nocobase config check
pnpm dev
```

`config init` creates a local `config.yml`; it contains runtime secrets and must
not be committed.

## End-to-end tests

`pnpm test:e2e:app` starts a disposable application (fresh SQLite database, free
port), runs the Playwright suite in `tests/playwright/`, and stops it again.
Pass test files to run only them:

```sh
pnpm test:e2e:app tests/playwright/crm-legal-deadline-risk.test.ts
```

`pnpm test:e2e` runs Playwright against an application you started yourself;
set `APP_URL`, for example `APP_URL=http://127.0.0.1:13000/main pnpm test:e2e`.

A machine whose Chromium is not the one Playwright installed can point the
suite at it with `PLAYWRIGHT_CHROMIUM_EXECUTABLE` and add launch flags with
`PLAYWRIGHT_CHROMIUM_ARGS`, for example `--disable-gpu`.

## Build for Studio

```sh
pnpm build --target linux-x64 --node-version 24 --tar
```

The archive is written to `storage/exports/dist.tar.gz`. Upload it using the
Studio deployment guide and a full commit SHA from this repository.
