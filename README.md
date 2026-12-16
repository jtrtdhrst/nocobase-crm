# NocoBase CRM

NocoBase 3.0.0-beta.1 application source for the `NocoBase CRM` Studio project.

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

## Build for Studio

```sh
pnpm build --target linux-x64 --node-version 24 --tar
```

The archive is written to `storage/exports/dist.tar.gz`. Upload it using the
Studio deployment guide and a full commit SHA from this repository.

## Architecture

See [backend architecture](docs/backend-architecture.md) for server route boundaries,
authorization rules, and mutation invariants.
