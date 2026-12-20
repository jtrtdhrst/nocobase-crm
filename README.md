# NocoBase CRM

NocoBase 3.0.0-beta.1 application source for the **NocoBase CRM** Studio project.

## Requirements

- Node.js 24+
- pnpm 11.28.5

## Project layout

| Path | Contents |
| --- | --- |
| `client/` | CRM pages, application shell, shared UI and client-side extensions |
| `server/` | API routes, CRM services, lifecycle handlers and runtime configuration |
| `database/main/migrations/` | Application-owned, forward-only database migrations |
| `packages/` | Internal NocoBase plugins maintained with this app |
| `tests/` | Client, server, migration, project and browser tests |
| `docs/` | Product requirements, architecture notes, operations and implementation briefs |

## Local development

```sh
pnpm install
pnpm nocobase config init --dialect sqlite
pnpm nocobase config check
pnpm dev
```

`config init` creates a local `config.yml` with runtime secrets. Keep it out of Git.

## Validation

```sh
pnpm check
pnpm test:e2e:app
```

`pnpm check` runs the package, OpenAPI, lint, formatting, type, unit/integration and build checks. The disposable E2E runner starts a fresh SQLite application, runs the selected Playwright specs, then removes its temporary files:

```sh
pnpm exec playwright install --with-deps chromium
pnpm test:e2e:app tests/playwright/crm-lead-opportunity-project.test.ts
pnpm test:e2e:app tests/playwright/crm-company-contact-model.test.ts
pnpm test:e2e:app tests/playwright/crm-opportunity-activity-indicator.test.ts
```

The required **NocoBase Studio CRM Test** workflow runs typecheck, unit/integration tests, these three isolated browser flows, and the Linux deployment build. Other Playwright files are local-only until they are explicitly added to that workflow.

`pnpm test:e2e` targets an application you started yourself. Set `APP_URL`, for example:

```sh
APP_URL=http://127.0.0.1:13000/main pnpm test:e2e
```

## Build for Studio

```sh
pnpm build --target linux-x64 --node-version 24 --tar
```

The archive is written to `storage/exports/dist.tar.gz`. Upload it using the Studio deployment guide and a full commit SHA from this repository.

## Documentation

Start with the [documentation index](docs/README.md). It groups current product and architecture references, completed implementation briefs, and operational procedures. See [docs/deployment.md](docs/deployment.md) before preparing a Studio or production release.
