# CRM UI screen map and backlog

Snapshot: 20 December 2026, `agent/PM-29` (based on `agent/PM-27`, which rebuilt
Home). This map follows `client/routes.ts` as the source of truth and covers
every application-owned screen; the plugin-owned boundary is described, not
changed. The visual conventions are in [`design-system.md`](./design-system.md).
The per-area follow-up work is tracked in the Studio project **NocoBase CRM**
(issues PM-30 … PM-45, listed at the end of each section).

Legend: **good** = uses the shared frame, list, states and tokens; **partial** =
some pieces are shared but the screen still has local dialogs, missing phone
cards or missing states; **gap** = the route exists but the UI is not reachable
or not implemented here.

## Ownership boundary

Application-owned (this repository): the routes in `client/routes.ts`, the shell
under `client/layouts/` and `client/routing/`, the theme and `client/styles.css`,
every CRM page under `client/pages/crm/`, the shared components under
`client/components/`, the auth/home pages under `client/pages/`, the
application-owned settings pages (`client/pages/settings/`, `client/pages/me/`)
and the locale files.

Plugin-owned (installed NocoBase packages, never restyled here): authentication
guards and session, the header-action registry, the notification inbox and its
settings, the Mail workspace page, the Knowledge page, Agents, Users/roles/
plugins administration pages, and the Workflow engine behind the application's
own definitions/executions page. `client/extensions/` holds UI Registry sources
installed into the application; they are used as shipped.

Planner (`/planner`) is **not** in this checkout: PM-20 added it on
`feat/planner-clickup-style`, which is still in review. It is a separate,
pending scope - never merge or cherry-pick it into PM-29 work, and do not edit
`client/routes.ts` or Planner UI in the common foundation slices.

## Sales (Sprzedaż)

| Screen                | Route                            | File                                            | State   | Notes                                                                                                 |
| --------------------- | -------------------------------- | ----------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Leads workspace       | `/crm/leads`                     | `leads-inbox.tsx`                               | good    | Page frame, `DataTable`, phone cards, URL state, route children.                                      |
| Lead create           | `/crm/leads/new`                 | `lead-create.tsx`                               | good    | `RouteDialog`; the largest lead form.                                                                 |
| Lead detail           | `/crm/leads/:leadId`             | `lead-detail.tsx`                               | partial | `RouteDrawer`; matter create/link are local `CrmFormDialog`s.                                         |
| Lead labels           | `/crm/leads/:leadId/edit-labels` | `lead-labels.tsx`                               | good    | `RouteDialog`.                                                                                        |
| Create/link lead task | `…/create-task`, `…/link-task`   | `lead-task-create.tsx`, `lead-task-link.tsx`    | good    | `RouteDialog` forms.                                                                                  |
| Opportunities         | `/crm/opportunities`             | `opportunities.tsx`, `opportunities-kanban.tsx` | good    | The pilot: list + board, Pipedrive-style active stages, Won/Lost as outcomes, URL state, phone cards. |
| Opportunity preview   | `/crm/opportunities/:id/drawer`  | `opportunity-preview.tsx`                       | partial | `RouteDrawer` with many sections; the largest CRM file.                                               |
| Projects              | `/crm/projects`                  | `projects.tsx`                                  | partial | `DataTable` without phone cards; preview is a route drawer.                                           |
| Project preview       | `/crm/projects/:id/drawer`       | `project-preview.tsx`                           | partial | `RouteDrawer`; the new-task form is a local `CrmFormDialog`.                                          |
| Project detail        | `/crm/projects/:projectId`       | `project-detail.tsx`                            | good    | Full-page delivery project.                                                                           |

Backlog: **PM-34** Leads/Inbox, **PM-35** Opportunities funnel, **PM-36**
Opportunity preview, **PM-37** Projects.

## Clients (Klienci)

| Screen                             | Route                                           | File                        | State   | Notes                                                                                                         |
| ---------------------------------- | ----------------------------------------------- | --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| Companies                          | `/crm/companies`                                | `companies.tsx`             | partial | `DataTable` without phone cards; create/edit/detail are local dialogs; NIP lookup; legacy email review panel. |
| Legacy company email review        | part of Companies                               | `company-email-review.tsx`  | partial | Administrative queue; must stay behind `crm.companyEmailMigration`.                                           |
| Contacts                           | `/crm/contacts`                                 | `contacts.tsx`              | partial | `DataTable` without phone cards; create/edit/detail are local dialogs.                                        |
| Customer 360                       | `/crm/customers/:customerType/:customerId`      | `customer-profile.tsx`      | partial | Many sections in one page; record overlays are route children.                                                |
| Related record                     | `/crm/customers/…/record/:recordKind/:recordId` | `customer-record.tsx`       | good    | `RouteDrawer`.                                                                                                |
| Client relationships / Add contact | components                                      | `company-relationships.tsx` | partial | Local `CrmFormDialog`; shares create-lead and create-project actions.                                         |
| Customer note/attachment           | components                                      | `customer-forms.tsx`        | partial | Note is a local `CrmFormDialog`; attachment uses a `Dialog` and the file field.                               |

Backlog: **PM-38** Companies + legacy email queue, **PM-39** Contacts,
**PM-40** Customer 360 and relationships. Companies have no email of their own:
contact data belongs to people (contacts).

## Work (Praca)

| Screen          | Route                    | File                                                                             | State   | Notes                                                                                                                 |
| --------------- | ------------------------ | -------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------- |
| Tasks           | `/crm/tasks`             | `tasks.tsx`, `tasks-kanban.tsx`                                                  | partial | `DataTable` + board without phone cards; local dialogs; a task form uses `type='date'`.                               |
| Legal matters   | `/crm/matters`           | `matters.tsx`                                                                    | partial | `DataTable` without phone cards; local create/edit/detail dialogs.                                                    |
| Legal deadlines | `/crm/legal-deadlines`   | `legal-deadlines.tsx`, `legal-deadline-risk.tsx`, `legal-deadlines-calendar.tsx` | partial | List, calendar and risk views; phone cards; many local dialogs. Risk is shown with badges and text, not colour alone. |
| Planner         | `/planner` on PM-20 only | -                                                                                | gap     | API exists in `server/routes/planner.ts`; the UI is pending PM-20.                                                    |

Backlog: **PM-41** Tasks/Kanban (the sales task list must not show measured
time), **PM-42** Legal matters, **PM-43** Legal deadlines/calendar (risk
readable without colour), **PM-44** Planner integration/audit after the PM-20
decision.

## Cross-cutting (Przekrojowe)

| Screen                              | Route                                                        | File                                 | State   | Notes                                                                                   |
| ----------------------------------- | ------------------------------------------------------------ | ------------------------------------ | ------- | --------------------------------------------------------------------------------------- |
| Home                                | `/`                                                          | `pages/home/index.tsx`               | good    | CRM entry screen: pipeline and module cards, no invented figures.                       |
| Sign in / register / forgot / reset | `/login`, `/register`, `/forgot-password`, `/reset-password` | `pages/auth/*`                       | good    | Shared split layout; form column follows the theme, brand panel keeps `--auth-brand-*`. |
| Device approval                     | `/device`                                                    | `pages/auth/device.tsx`              | good    | CLI sign-in approval.                                                                   |
| Shell and navigation                | all pages                                                    | `client/layouts/`, `client/routing/` | good    | Sidebar, header, breadcrumbs, numeric shortcuts.                                        |
| Shared components and states        | all pages                                                    | `client/components/`                 | partial | `DataTable`, `ListFeedback`, `PendingButton`, `Loading`, form fields, overlays.         |
| Settings shell                      | `/settings`                                                  | `pages/settings/shell-routes.ts`     | good    | First permitted page opens from `/settings`.                                            |
| Workflow management                 | `/settings/workflows/*`                                      | `pages/settings/workflows/`          | good    | Definitions and executions are application-owned pages.                                 |
| Database explorer                   | `/settings/database-explorer`                                | `pages/settings/database-explorer/`  | good    | Plugin-owned UI, application route.                                                     |
| Permission workspace                | `/settings/…`                                                | `settings/permission-workspace.ts`   | good    | Application-owned configuration of the authorization UI.                                |
| Personal settings / Appearance      | `/me`, `/me/preferences`                                     | `pages/me/`                          | good    | Light/dark/system and default/compact presets.                                          |
| Mail intake panel                   | inside `/mail`                                               | `mail-lead-intake.tsx`               | partial | The Mail page is plugin-owned; this panel is application-owned.                         |

Backlog: **PM-30** shell and navigation, **PM-31** shared components and
states, **PM-32** Home and auth, **PM-33** full Polish localization audit,
**PM-45** application-owned settings, `/me` and Mail.

## Known cross-cutting findings

- Polish is a partial override: most CRM screens still fall back to English.
  Each module slice must ship its complete Polish copy; PM-33 is the final
  audit, not a standalone dictionary.
- Companies, Contacts, Tasks, Matters and Projects render a desktop table on a
  phone (no `renderCard`). Opportunities, Leads and Legal deadlines already
  have phone cards.
- Several modules still use local `Dialog`/`CrmFormDialog` for create, edit and
  detail instead of route overlays. The design system asks for route overlays;
  move them module by module.
- The task form uses a native date input in places; the design system requires
  the shared `DatePicker`.
- Planner is a known gap until PM-20 is accepted.
- The theme presets repeat declarations, but they are token-identical today;
  `tests/client/theme-tokens.test.ts` pins that contract.

## First foundation slice (this change)

Shared pieces, no module redesign:

- `index.html`: the boot screen reads the theme tokens with palette fallbacks,
  and a pre-paint script restores the saved colour mode and preset, or the
  server defaults from `nocobase-runtime-config` (`app.defaultColorScheme`,
  `app.defaultTheme`), before the first paint.
- `client/pages/auth/auth-page.css`: the authentication pages follow the
  application theme; only the brand panel keeps the always-dark
  `--auth-brand-*` palette.
- `client/pages/crm/shared.tsx`: form fields on `Field`/`FieldError` with
  `aria-invalid`/`aria-describedby`, request errors and pending state in
  `CrmFormDialog`, better row actions and detail fields.
- `client/components/list-feedback.tsx`: an actionable description for failed,
  forbidden and unauthenticated lists.
- `client/styles.css`: a 32px touch-target floor on coarse pointers, for both
  presets.
- `client/locales/*`: the new strings in en-US, zh-CN and pl-PL.
- `docs/design-system.md`: updated to the shipped behaviour.
