# NocoCRM

NocoCRM is a sales CRM built on NocoBase 3.0.0-beta.1. Manage leads, companies, contacts, opportunities and follow-up tasks in one workspace.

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
