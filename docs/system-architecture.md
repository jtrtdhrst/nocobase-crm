# System architecture

This is the architecture of the NocoBase CRM application as it is implemented in
this repository. It describes the shipping source, not a plan: every statement
names the file it comes from, and anything that is absent, partial or only
declared is marked as such.

Snapshot: the commit that added this document (December 2026), based on `main`.
The code is authoritative; when this document and the code disagree, the code
wins and this document should be corrected.

Related documents:

- Product requirements and the per-module system description:
  [`crm-prd.md`](./crm-prd.md)
- Visual system and application shell: [`design-system.md`](./design-system.md)
- Deployment and the release gate: [`deployment.md`](./deployment.md)
- AI data boundary: [`ai-data-privacy-guard.md`](./ai-data-privacy-guard.md)

## 1. Baseline and the application/framework boundary

`package.json` declares the application `nocobase-crm` version `3.0.0-beta.1`,
generated from `@nocobase/app-template-default` (`nocobase.templatePackage`). It
runs the NocoBase 3 client and server packages: `@nocobase/app-client`
`4.0.0-beta.19` (dev dependency, bundled into the SPA) and
`@nocobase/app-server` `5.0.0-beta.18` (dependency). The surrounding stack is
React 19, React Router 7, TanStack Table 8, Tailwind CSS 4, Vite 6, TypeScript 7
and Base UI behind the shadcn/ui primitives.

The framework owns the runtime, HTTP routing, authentication, authorization
engine, i18n runtime and the plugin system. This application owns:

| Path                              | What the application owns here                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `client/`                         | The SPA: routes, pages, layout, theme, locales, local components, plugin registration           |
| `server/`                         | App runtime contributions: config, plugins, service providers, HTTP routes, locales, lifecycles |
| `database/main/`                  | Migrations and seeds for the `main` connection                                                  |
| `packages/`                       | Two local NocoBase plugins (AI data privacy guard, Google Calendar sync)                        |
| `cli/`                            | CLI plugin registration                                                                         |
| `tests/`                          | Vitest, Playwright and migration tests                                                          |
| `docs/`, `README.md`, `AGENTS.md` | Product, architecture and development documentation                                             |

Entry points:

- Client: `client/index.tsx` → `client/runtime.ts` → `client/app.ts`
  (`createApp`) → `client/routing/app-router.tsx`.
- Server: `server/standalone.ts` (standalone start) → `server/embedded.ts`
  (`createServer`) → `server/runtime.ts` (runtime definition) →
  `server/app.ts` (`createApp`).

Configuration is code-first in `server/config/` (one file per subsystem,
aggregated by `server/config/index.ts`), with environment variables and an
optional `config.yml`. `config.example.yml` documents the available sections;
`config.yml` is ignored by Git (`.gitignore`) and holds runtime secrets. The
application's base path is not hardcoded: it comes from the runtime routing
(`server/config/app.ts`), and `client/routes.ts` paths are relative to it.

## 2. Client architecture

### Bootstrap and providers

`client/index.tsx` mounts the app into `#root`, restores theme preferences
(`client/theme/theme-preferences.ts`, presets in `client/theme/theme-presets.ts`)
and reports startup failures with `client/startup.tsx`. `client/app.ts` builds
the `ClientApplication` and installs the React providers: the i18n provider, the
sidebar-preference provider (`client/layouts/use-sidebar-preference.ts`), and the
providers from `client/react-providers.ts` (the theme provider and the single
toast host). Client service providers (`client/service-provider.ts`) register
the toaster, the CRM inbox source/renderer and the document title.

### Routing and navigation

- All routes are declared in `client/routes.ts` with `defineAppRoutes`:
  business pages (`/`, `/crm/*`, `/mail` and others contributed by plugins),
  auth pages, and the CRM modules. Administration pages use
  `defineSystemSettingsRoutes` under `/settings`, and personal settings use
  `definePersonalSettingsRoutes` under `/me` (`client/pages/settings/`,
  `client/pages/me/routes.ts`).
- `createApplicationRoutes()` also composes the settings shell
  (`client/pages/settings/shell-routes.ts`), workflow settings
  (`client/pages/settings/workflows/routes.ts`) and the database explorer
  (`client/pages/settings/database-explorer/routes.ts`).
- Each route has a lazy `componentLoader`, an optional `navigation` entry and an
  `authz` declaration. `client/routing/route-tree.tsx` and
  `client/routing/app-router.tsx` build the tree; `client/layouts/app-layout.tsx`
  renders the shell (sidebar, header, breadcrumbs, content width).
- Customer 360's detail trail is declared by its page through `usePageBreadcrumb`
  in `client/pages/crm/customer-profile.tsx`, so a direct detail URL keeps its
  contacts/companies parent available after that lazy page module mounts.
- `authz` on a route controls browser navigation only. The CRM API endpoints do
  their own authorization on every request (see the comment in
  `client/routes.ts` and section 5).
- The sidebar is `client/layouts/components/navigation-menu.tsx`; the numeric
  shortcuts (`1`–`8`, `9` for More) are `client/layouts/use-navigation-shortcuts.ts`
  and `client/lib/navigation-shortcuts.ts`, specified in
  [`keyboard-number-navigation.md`](./keyboard-number-navigation.md).

### UI, theme and locales

- shadcn/ui primitives live in `client/components/ui/` and are generated by the
  shadcn CLI, never hand-written. NocoBase UI Library items
  (`PageContainer`, `PageHeader`, `RouteDialog`, `RouteDrawer`, `RouteChildPage`,
  `DataTable`, …) and application components live in `client/components/`.
- Styling uses semantic Tailwind tokens only. Design tokens are in
  `client/theme/themes/default.css` and `compact.css`; shared treatments are in
  `client/styles.css`. The conventions are recorded in
  [`design-system.md`](./design-system.md) and `.agents/rules/components.md`.
- Client locales are loaded per language by `client/locales/index.ts`:
  `en-US`, `pl-PL` and `zh-CN`. The application's copy is `en-US.ts` and
  `zh-CN.ts`; `pl-PL.ts` is an override layer over English and translates only
  part of the interface, including CRM navigation and shared pending feedback
  (`working`, `longWait`); untranslated copy falls back to English.
  Template copy lives in `client/locales/system/` and is replaced by a template
  upgrade.
- Server locales are `server/locales/index.ts` (`en-US`, `zh-CN`).
- Client plugins are registered in `client/plugins.ts`; the authorization plugin
  receives this application's page catalog, permission workspace and page titles
  (`client/pages/settings/permission-catalog.ts`,
  `permission-workspace.ts`, `page-permission-titles.ts`). Header actions are
  declared in `client/header-actions.ts`; page overrides taken from plugins are
  in `client/overrides/index.ts` (generated, currently empty).

## 3. Server architecture

`server/runtime.ts` assembles the runtime contributions: config, plugins,
service providers, routes, API route overrides and server locales.
`server/app.ts` creates the application and registers the core providers
(database, i18n, logging, caching, id generator, secrets, session, drive, queue,
jobs, message broker, runtime modules, audit), the HTTP middleware (request
logging, session, i18n), the health route and the SPA root routes.

### HTTP API

- Routes are contributed from `server/routes/index.ts`: `crm.ts`,
  `crm-agent.ts`, `planner.ts`, `workflows.ts`, `company-intelligence.ts`.
- Each route file uses `defineApiRoutes` (`@nocobase/app-server/router`) and a
  Hono router. Every business path installs `authentication.required()` and
  `authorization.middleware()` for exactly its own paths, for example
  `router.use(['/crmCompanies/*', '/crmContacts/*', …], …)` in
  `server/routes/crm.ts`. There is no blanket `router.use('*', …)`.
- Handlers validate input with `apiValidator()` (zod), declare themselves with
  `describeRoute()`, return `{ data }` through `dataResponse()`, and raise
  `ApiError` with structured codes; `apiErrorHandler` renders errors. The OpenAPI
  document is served at `<base>/api/swagger`.
- `server/routes/crm.ts` is the main CRM API: standard list/view/create/update
  endpoints for CRM collections plus business actions such as lead conversion
  (`/crmLeads/:id/convert`), lead rejection, mail capture, matter create/link,
  client relationships, company VAT lookup, won-opportunity project creation,
  Customer 360, notes, attachments, task time entries and the opportunity
  lifecycle (`/crmOpportunities/lifecycle`, `/crmOpportunities/:id/fire`).
  `server/routes/crm-agent.ts` exposes the agent-facing CRM subset,
  `server/routes/planner.ts` the planning board and schedule blocks,
  `server/routes/workflows.ts` lifecycle definitions/executions and
  `server/routes/company-intelligence.ts` the read-only company intelligence
  endpoint.
- `server/overrides/index.ts` is the generated list of API routes taken over from
  plugins; it is empty in this checkout.

### Service providers and lifecycles

`server/providers/index.ts` registers:

- `SubmissionProvider` (`server/providers/submission.ts`): requires an operation
  key for standard data writes, wires the repository idempotency token and
  prunes mutation receipts.
- `ConversationSharingProvider` (`server/providers/conversation-sharing.ts`):
  gives the Agents plugin the application's user directory (no user model of
  its own).
- `CliActionGateProvider` (`server/providers/cli-action-gate.ts`): maps a
  command's `x-cli.action` to the permission that grants it.
- `CrmProvider` (`server/providers/crm.ts`): the CRM domain provider. It
  registers the VAT registry service, the lifecycle runtime, the CRM
  collections with the authorization engine, eleven composite CRM resources
  (company, contact, opportunity, project, task, lead, Customer 360,
  client relationship, legal deadline, matter, company email migration), the
  CRM sections in the permission UI, the lifecycle settings entries, agent
  actions and the mail-lead notification template.

Two lifecycles are defined in `server/lifecycles/`:

- `opportunityLifecycle` (`opportunity.ts`): stages `new → qualified →
proposal → negotiation → won`, with `lost` reachable from the active stages.
  Stage changes happen only through the lifecycle runtime, never through a form
  or plain CRUD write.
- `companyVatLifecycle` (`company-vat.ts`): the asynchronous VAT lookup state
  machine (`notRequested → pending → fetching → enriched | notFound | failed`)
  with the effect that calls the registry.

The lifecycle runtime and its jobs come from `@nocobase/lifecycle` and
`@nocobase/lifecycle/jobs`; the transition log and effect runs are stored in
`lifecycleTransitions` and `lifecycleEffectRuns` (created in
`database/main/migrations/202612130001_create_crm.ts`).

### Idempotency and transactions

Business writes run through `executeIdempotentMutation`
(`@nocobase/app-server/router`) with an `Idempotency-Key` header. It authorizes
before opening the transaction, stores a receipt in `mutationReceipts`
(migration `202611020002_create_mutation_receipts.ts`) and replays the stored
answer for a repeated key instead of repeating the write. Lead conversion
claims the lead with a conditional update inside the same transaction, so a
losing concurrent conversion rolls its opportunity back; winning an opportunity
creates the project in the same transaction as the stage change.

## 4. Data model

The schema is the ordered, immutable history in `database/main/migrations/`
(plus `packages/*/database/migrations/` for the two local plugins). Each
migration is self-contained and has an explicit `down`; `database/main/collections/`
is generated output and is not checked in. `database/main/seeds/` contains no
application seed in this checkout.

The `main` connection is SQLite by default (`server/config/database.ts`,
`storage/database.sqlite`); `DB_DIALECT` and the other `DB_*` variables point it
at another supported database.

Collections created by the application migrations:

- Client identity: `crmCompanies`, `crmContacts`
- Sales: `crmLeads`, `crmOpportunities`, `crmClientRelationships`
- Delivery: `crmProjects`
- Work: `crmTasks`, `crmTaskTimeEntries`, `crmTaskScheduleBlocks`
- Legal: `crmMatters`, `crmLegalCases`, `crmLegalDeadlines`, `crmLegalDeadlineEvents`
- Customer context: `crmNotes`, `crmAttachments`
- Company intelligence: `crmCompanySourceSyncs`, `crmCompanyFinancialSnapshots`,
  `crmCompanyProcurementEvents`, `crmCompanyEmailMigrationReview`
- Infrastructure: `lifecycleTransitions`, `lifecycleEffectRuns`,
  `mutationReceipts`, `deviceCode`

The key links (each is a real foreign key in the migrations):

| Link                                                                                           | Meaning                                                                        |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `crmLeads.convertedOpportunityId` → `crmOpportunities` (unique)                                | A converted lead points at the one opportunity it produced                     |
| `crmProjects.sourceOpportunityId` → `crmOpportunities` (unique)                                | One won opportunity opens at most one project                                  |
| `crmMatters.leadId`, `opportunityId`, `clientCompanyId`, `clientContactId`                     | A matter ties legal work to its originating lead/opportunity and its client    |
| `crmTasks.leadId`, `companyId`, `contactId`, `opportunityId`, `projectId`                      | An activity belongs to the records it works on; delivery tasks use `projectId` |
| `crmClientRelationships.leadId` / `opportunityId` × `contactId` / `companyId` with `partyRole` | The unified party model (`client`, `other_party`, `representative`)            |
| `crmLegalDeadlines.caseId` → `crmLegalCases`                                                   | A deadline belongs to a legal case                                             |

## 5. Access, validation, transactions and privacy

- Authentication is the NocoBase authentication plugin: session cookies plus
  Better Auth plugins declared in `server/config/auth.ts` (username, API key,
  device authorization for the CLI, bearer). The CLI signs in through the
  browser device flow (`/device`); `CLI_CLIENT_IDS` lists the accepted clients.
- Authorization is the NocoBase authorization engine
  (`server/config/authorization.ts`: permission sets with root and member).
  Composite CRM resources are declared in `server/crm-resources.ts`; declaring
  them grants nothing. Roles are granted by administrators in User management.
  Every write re-checks visibility of referenced records, an invisible record is
  denied like a missing one, and repositories are read with `withPolicy(...)`
  so record scopes and field grants apply.
- Validation happens twice: the client forms normalize input (for example NIP),
  and the server repeats it for every write path with `apiValidator()` and zod
  schemas in the route files, so an API call cannot bypass a form rule. Duplicate
  business keys answer `ALREADY_EXISTS` (409); lifecycle violations map to
  400/409 through `lifecycleErrorFields()`.
- Transactions: see section 3 (idempotent mutations, conversion claim,
  won→project).
- Privacy: the local plugin `@nocobase/app-plugin-ai-data-privacy-guard`
  (`packages/app-plugin-ai-data-privacy-guard/`) sits between business AI
  callers and CRM data. It applies an explicit per-collection/field allowlist
  (`ALLOW`, `REDACT`, `PARTIAL_MASK`, `OMIT` with `OMIT` as the default), always
  redacts confidential field names, intersects with the caller's real CRM
  authorization instead of widening it, and writes an audit row without
  business values. Human CRUD is unchanged. The full boundary, coverage matrix
  and limitations are in [`ai-data-privacy-guard.md`](./ai-data-privacy-guard.md).

## 6. Main CRM flows

The flow below follows the routes and migrations named in sections 3 and 4.

```mermaid
flowchart LR
  C["crmCompanies / crmContacts"] --> L["crmLeads"]
  C --> O["crmOpportunities"]
  L -->|"convert"| O
  O -->|"won"| P["crmProjects"]
  O --> T["crmTasks"]
  P --> T
  L -.->|"matter link"| M["crmMatters"]
  O -.->|"matter link"| M
  R["crmClientRelationships"] -.->|"mirrors client link"| L
  R -.-> O
  K["crmLegalCases"] --> D["crmLegalDeadlines"]
```

- Lead intake: leads arrive manually or from Mail (`/crmLeads/captureMail`),
  carrying `intakeSource`, `intakeSummary` and `requestedOutcome`; raw message
  bodies are not copied into the CRM.
- Lead → opportunity: `/crmLeads/:id/convert` requires a qualified lead and a
  contact or company, creates the opportunity, claims the lead and copies the
  client relationship.
- Opportunity → project: the opportunity stage is driven by the lifecycle;
  winning it creates the project, and `/crmOpportunities/:id/create-project`
  repeats the action safely.
- Activities: `crmTasks` are the calls, meetings, emails, follow-ups and tasks
  shown on the opportunity board and the tasks workspace.
- Legal work: matters are the legal unit behind a client, and legal deadlines
  are registered against legal cases with a derived risk state
  (`server/providers/legal-deadline-risk.ts`).

## 7. AI and agents

- The Agents plugin is registered on both sides (`server/plugins.ts`,
  `client/plugins.ts`) and configured in `server/config/agents.ts`. The CRM
  provider publishes the agent actions (`AGENT_ACTIONS` in
  `server/providers/crm.ts`), and the CLI action gate limits what a command may
  do to the caller's permissions.
- Agent-facing CRM HTTP routes are `server/routes/crm-agent.ts`.
- Model conversations are the Agents plugin's own; this application registers
  no custom context resolver that reads CRM rows (see
  [`ai-data-privacy-guard.md`](./ai-data-privacy-guard.md)).
- MCP: the repository's `.mcp.json` registers only the shadcn MCP server for
  component work. [`nocobase-studio-mcp.md`](./nocobase-studio-mcp.md) documents
  the Studio MCP integration used by the team, not an application runtime
  feature.

## 8. Integrations

| Integration          | Source                                                                    | Notes                                                                                           |
| -------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Mail                 | `@nocobase/app-plugin-mail` (`client/plugins.ts`, `server/plugins.ts`)    | Mail capture creates CRM leads; the Mail workspace is enabled and Team mail is hidden           |
| Notifications        | `@nocobase/app-plugin-notification`, `-in-app`, `-providers`, `-web-push` | The CRM provider registers the mail-lead template; the plugins own the inbox and settings pages |
| Google Calendar      | local plugin `packages/app-plugin-google-calendar-sync/`                  | Two-way synchronization for the CRM planner; OAuth credentials are runtime configuration        |
| VAT registry         | `server/providers/vat-registry.ts`, lifecycle `company-vat.ts`            | Calls an external Polish VAT registry; `CRM_VAT_REGISTRY_ENDPOINT` can point tests at a stub    |
| Company intelligence | `server/routes/company-intelligence.ts`                                   | Read-only endpoint over the intelligence collections; see the gap note below                    |
| Files                | `@nocobase/app-plugin-file`, Drive providers                              | Attachments and customer files                                                                  |

## 9. Testing and CI

Tests live in `tests/`:

- `tests/client/` (Vitest + Testing Library, including page harness tests)
- `tests/server/` (API and service tests against a real application)
- `tests/database/` (migration `up`/`down` tests)
- `tests/project/` (repository-level checks such as the AGENTS.md size and links,
  config example, package checks)
- `tests/playwright/` (browser flows, run with `pnpm test:e2e` or
  `pnpm test:e2e:app`, which starts a disposable application with a per-run
  Vite cache so separate local runs cannot invalidate lazy route modules for
  each other)

GitHub workflows in `.github/workflows/`:

- `nb-studio-crm-test.yml`: on pull requests to `main` runs `pnpm typecheck`,
  `pnpm test`, two CRM Playwright suites and the deployment build; on pushes to
  `main` it also deploys the exact commit to the Studio Test app and marks the
  release as production in Studio.
- `nb-studio-nocobase-crm-preview.yml`: deploys each pull request to its own
  preview app and runs the Playwright suite against it.
- `nb-studio-crm-auto-tag.yml`: tags a release after the test workflow succeeds
  on `main`.
- `nb-studio-help-discovery.yml`: manual `nb-studio` help capture.

## 10. Build and deployment

- Build: `pnpm build --target linux-x64 --node-version 24 --tar` (`scripts/build.mjs`
  delegates to the NocoBase app CLI). The archive is
  `storage/exports/dist.tar.gz`.
- Container: the root `Dockerfile` builds the application from source or from a
  prebuilt `dist/`, with runtime configuration mounted at `/app/config.yml` and
  persistent data at `/app/storage`.
- Deployment procedure, the verified target and the release gate are in
  [`deployment.md`](./deployment.md); configuration variables are listed in
  `config.example.yml` and `docs/environment.md`.

## 11. Known gaps and uncertainties

These are real gaps in this checkout, not plans:

- Company intelligence: the storage collections and the read endpoint exist,
  but the CEIDG/KRS/REGON/TED/BZP adapters that would fill them are not in this
  repository. The data can only be correct if something outside this source
  writes it.
- Planner: `server/routes/planner.ts` registers the board and schedule-block API,
  but `client/routes.ts` declares no Planner page in this checkout, so the
  ClickUp-style week view described in `docs/planner-clickup-spec.md` is not
  reachable from the UI here.
- Polish locale: `client/locales/pl-PL.ts` is a partial override; only the CRM
  company labels and the home page are translated, the rest falls back to
  English.
- `database/main/collections/` and `.agents/skills/` are generated and absent
  from Git; they appear after the application is built or `pnpm install` runs.
- Production: the Coolify mapping described in `docs/deployment.md` is a
  verified candidate, but production deployment is still gated and this
  document does not claim it has happened.
