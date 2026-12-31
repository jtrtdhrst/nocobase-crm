# CRM design system and application shell

> Deliverable copy for the CRM Knowledge tab (`/crm/knowledge`). This run had no
> authorized session or API key for the CRM app, so the entry still needs to be
> added to the Knowledge tab from this file.

This is the one visual system the CRM builds on. It is not a component library
of its own: it records which existing NocoBase pieces are authoritative, how
they are used together, and what a new page must reuse instead of restyling.
The pilot is the Opportunities page (`/crm/opportunities`).

## Where each part lives

| Part                                                | Source of truth                                                                                                      |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Colour, type, spacing, radii, shadows               | `client/theme/themes/default.css` (and `compact.css`)                                                                |
| Shared treatments (focus, badges, overlays, tables) | `client/styles.css`                                                                                                  |
| shadcn/ui primitives                                | `client/components/ui/` (CLI-generated, never hand-written)                                                          |
| NocoBase UI Library items                           | `client/components/` (`PageContainer`, `PageHeader`, `RouteDialog`, `RouteDrawer`, `RouteChildPage`, `DataTable`, …) |
| Shell (sidebar, header, breadcrumbs, content width) | `client/layouts/`, `client/routing/`                                                                                 |
| Page copy                                           | `client/locales/en-US.ts`, `client/locales/zh-CN.ts`, and the `pl-PL.ts` override layer                              |

The engineering rules behind the table are in `.agents/rules/components.md` and
`.agents/rules/shell.md`; this document is the design summary a page author
reads first. The per-screen inventory and its follow-up backlog are in
[`crm-ui-screen-map.md`](./crm-ui-screen-map.md).

## Audit: what the application is built from

- NocoBase 3 application (`@nocobase/app-template-default`), application
  version `3.0.0-beta.1`; the client runtime is `@nocobase/app-client`
  `4.0.0-beta.19`, the server `@nocobase/app-server` `5.0.0-beta.18`.
- React 19, React Router 7, TanStack Table 8, Tailwind CSS 4, Vite 6,
  Base UI (`@base-ui/react`) behind the shadcn/ui primitives, Lucide icons.
- Client plugins are registered in `client/plugins.ts` (authentication,
  authorization, users, notifications, file, mail, agents, knowledge, table
  views, AI data privacy guard, …). Each contributes its own pages and header
  actions.
- **NocoBase Core / plugin-owned UI** (installed, not edited here): the
  authentication guards and session, i18n hooks, the header-action registry,
  the inbox and notification pages, System settings pages (users, roles,
  database explorer, plugins, …), and the global providers in
  `client/layouts/app-layout.tsx`.
- **Application-owned UI** (this repository): the shell under `client/layouts/`
  and `client/routing/`, the theme under `client/theme/` and
  `client/styles.css`, every CRM page under `client/pages/crm/`, the shared
  components under `client/components/`, and the shadcn primitives installed
  into `client/components/ui/`.

Core supplies the platform; the application supplies the CRM workspace on top
of it, in the same visual language.

## Foundations

### Typography

- Family: `--font-sans` for everything; headings use `--font-heading`, which
  follows the sans family. Monospace only for code and identifiers.
- Scale (Tailwind tokens, no arbitrary sizes): `text-xs` for metadata, badges
  and table hints; `text-sm` for body copy in tables, forms and cards;
  `text-base` for page body; `text-lg` for dialog titles and section titles of
  overlays; `text-xl` for figures in a summary card; `text-2xl` for the page's
  single `h1`.
- Hierarchy: the page title is the only `h1` (`PageHeader`); overlay and section
  titles are `h2`/`h3` at `text-lg`/`text-sm font-medium`; supporting text is
  `text-muted-foreground`.
- Weight carries hierarchy: 600 for titles and figures, 500 for labels and
  badges, 400 for body. Do not use colour as the only difference.

### Spacing and sizing

- One unit: `--spacing` (0.25rem in the default preset, 0.225rem in compact).
  All padding, gaps and control heights derive from it.
- Page frame: `PageContainer` gives `p-4` on phones, `sm:p-6`, `md:p-8`, and
  `space-y-4`/`sm:space-y-6` between sections. A page is one `PageContainer`.
- Header row height: 16 units (`h-16`) in both the sidebar brand and the header.
- Table rows: `DataTable`'s density presets (`compact`, `standard`,
  `comfortable`); a page does not override cell padding.
- Overlays: 4 units of padding inside dialogs and drawers; footer buttons share
  the semantic-slot sizing rule in `client/styles.css`.
- Touch targets: on a coarse pointer (a phone or tablet) every button, input,
  select, menu item and tab stays at least 32px high, in both presets
  (`client/styles.css`). The compact preset may tighten density, never below
  that floor; a checkbox, radio or switch keeps its own box inside a label.

### Colour

Only semantic Tailwind tokens. Never a palette class (`bg-blue-100`), a hex
value, `rgb()` or `hsl()` in a page.

| Role          | Token(s)                                                                  | Used for                                |
| ------------- | ------------------------------------------------------------------------- | --------------------------------------- |
| Ground        | `background`, `foreground`                                                | Page and text                           |
| Surface       | `card`, `popover`, `sidebar`                                              | Panels, overlays, navigation            |
| Quiet surface | `muted`, `muted-foreground`, `hover`                                      | Table headers, hints, hover             |
| Action        | `primary`, `primary-foreground`, `accent`, `accent-foreground`            | The one primary button, selected states |
| Line          | `border`, `input`, `ring`                                                 | Dividers, field outlines, focus         |
| Danger        | `destructive`                                                             | Destructive actions and their menus     |
| Status        | `--status-success`, `--status-warning` (+ their backgrounds)              | Meaning, never decoration               |
| Brand panel   | `--auth-brand-background`, `--auth-brand-highlight`, `--auth-brand-muted` | The always-dark sign-in panel           |
| Data series   | `chart-1` … `chart-5`                                                     | Stage markers and charts                |

Both light and dark mode define every token in the table, except the
`--auth-brand-*` palette: the brand panel is always dark, so that palette is
declared once on `:root` and intentionally shared by both modes. A new colour
role is added to both blocks of `client/theme/themes/default.css` (and
`compact.css`) first, then used as a token utility.

The pre-JavaScript boot screen in `index.html` is the one exception, because it
paints before any stylesheet of the application may be loaded: it reads
`--background` and `--primary` when they exist and otherwise falls back to the
matching light or dark palette entry of the default preset. A small inline
script restores the saved colour mode and preset (per application base path)
before the first paint, so a dark-mode or compact user does not see a light,
roomy flash; with nothing saved the system colour scheme decides. The sign-in pages follow the
same tokens as every other page; only their brand panel keeps the dedicated
always-dark `--auth-brand-*` palette.

### Radii, borders and shadows

- `--radius` is 0.5rem; `radius-sm/md/lg/xl` derive from it. Badges use
  `radius-md`, panels `radius-xl`, tables and cards `radius-lg`.
- Borders are one hairline in `border`. Cards and overlays are framed by the
  border, not by a heavy shadow; `shadow-xs/sm/md/lg` are the named runtime
  tokens for the few elevated pieces (kanban cards, toasts).
- No arbitrary values: `rounded-[5px]`, `p-[7px]`, `text-[13px]`,
  `shadow-[…]` are rejected by the UI checker.

### States

- Hover: surfaces move to `hover`/`muted`; rows and menu items highlight.
- Focus: one shared halo in `client/styles.css` (half-strength border plus a 2px
  ring at 20%); never remove it, never draw a second one.
- Selected: `accent` ground with `accent-foreground`, or the sidebar's
  `sidebar-primary`.
- Disabled: reduced contrast and `cursor-not-allowed`; the shared rules keep
  the pointer only on things that can be clicked.
- Invalid: `aria-invalid` and `text-destructive` messages under the field.
- Pending: `PendingButton` (with real `submitting`), `Spinner`/`Loading` for
  panels; the layout keeps its footprint while data loads.

## Controls

### Buttons and action hierarchy

- One primary button per page, dialog or drawer (each settings card counts as
  its own view). `default` variant is the primary; everything else is
  `outline` or `ghost`.
- Page-level actions (including Create) live in `PageHeader`'s `actions`, on
  the right. "Create" appears only there, never again in an empty list.
- Row actions are one "⋮" menu (`RowActions`) at the row's end: ordinary items
  first, destructive items last after a separator, nothing at all when the
  viewer may not act.
- Icon buttons carry an accessible name (and a tooltip when they act alone).
- Labels are short verbs: "Save", "Delete customer".

### Inputs, selects and form controls

- Every field: a `Label` above the control, a `*` after the label when
  required, `aria-required` on the control, and errors under it.
- Use `#components/ui/*` primitives (Input, Textarea, Select, Combobox,
  Checkbox, RadioGroup, Switch, Calendar/Popover through `DatePicker`) - never
  a native `input`, `select` or `textarea`, and never `type='date'`.
- Create/edit forms follow `RouteDialog`/`RouteDrawer` + `FeedbackForm`:
  `values` for the discard guard, field errors from the server, `PendingButton`
  in the footer, no `beforeClose`.
- Validation runs on submit (react-hook-form rules with translated messages),
  then re-checks as fields change. Never native `required`/`pattern`.

### Tables and data density

- Business lists use `DataTable` from `#components/data-table`, never a
  hand-written table. It owns search, filters, the phone filter sheet, sort,
  paging, the "Clear filters" action, loading/empty/no-results/failed states
  (`listState`) and phone cards (`renderCard`).
- Keep list state in the URL: `useTableUrlState` for page/page size/sort, and
  the page's own search params for search and filters. A list's state survives
  refresh, sharing and the return from a detail.
- The first column is the record's name/number and opens its detail
  (`RecordLink`). Row actions stay in one menu at the end (`RowActions`).
- Numbers are right-aligned and tabular; dates and money are formatted with
  `Intl` for the interface language; an empty value is a muted "—".
- Text longer than its cell truncates and shows the full value on hover
  (`truncate` + `title`). Phone cards repeat the important fields rather than
  the whole row.
- Phone cards put the name and status first, then the key fields, then the
  row's actions.

### Dropdowns, popovers and context menus

`DropdownMenu` for actions, `Popover` for transient panels (filters, pickers),
`ContextMenu` only where a right-click is genuinely expected - every action it
offers must also exist in the row menu for touch. Menus keep their keyboard
semantics; do not replace them with clickable divs.

### Dialogs and drawers

- Record dialogs and drawers are routes: `RouteDialog`, `RouteDrawer`,
  `RouteChildPage`; never a bare `Dialog` for a page's create/edit/detail.
- A drawer over a list keeps the list's query in the URL, so closing returns to
  the same filtered list.
- Footer: Cancel (outline) then one primary submit; the footer stays above the
  phone keyboard.
- An `AlertDialog` asks before anything destructive (delete, revoke, lose).

### Status and badges

- `StatusBadge` with a tone: `neutral`, `info`, `warning`, `success`. Choose by
  meaning, keep the text visible; never colour alone.
- Never `Badge` directly for a status and never a solid primary fill for one.
- One compact badge size everywhere (tables, details, cards).
- The same status has the same tone everywhere: opportunity stages come from
  `opportunityStageVisual()`, task statuses from their own map; a close date
  that has passed is `warning` in the list, the board and the summary alike.

### Empty, loading and error states

- Empty/no results/failed come from the list itself (`DataTable` `listState` →
  `ListFeedback`); a page does not invent a second empty card.
- Loading is the branded `Loading`/`Spinner`/`PendingButton`, with a skeleton
  for content placeholders; never a bare Lucide spinner.
- Errors keep the user's input, say what failed in their language, and offer
  Retry only when retrying can help (not for 401/403/404).
- A failed refresh keeps the previous rows and says so; a failure never reads
  as an empty list.

## Application shell

- **Sidebar**: shadcn `Sidebar` at 64 spacing units (12 in icon mode), grouped
  into sections; a section with no page of its own is a heading over its
  entries, a clickable parent is a collapsible sub-menu. Collapsed state is one
  preference shared by every layout and tab. On a phone it is a sheet at the
  same scaled width with a translated title; its entries are 36px high in the
  compact preset.
- **Navigation hierarchy**: business modules first (Leads, Clients, Legal
  matters, Opportunities, Tasks), then System settings pinned at the bottom.
  Distinct modules get distinct icons.
- **Header**: one 16-unit row with the sidebar toggle, a divider, the
  breadcrumbs of the current trail, and the registered actions plus the
  account menu (always last) on the right. The account menu holds personal
  settings, language and theme.
- **Content width**: `--app-content-max-width` (1440px) centred beside the
  sidebar; a route declares `layout: 'fullWidth'` only when the content is a
  board or canvas that needs the whole column (Opportunities does).
- **Page padding**: `PageContainer` only - no page adds its own outer padding
  and none removes it.
- **Page header and action placement**: `PageHeader` with the title, one
  sentence, and the page actions on the right; on phones the title keeps
  priority and actions wrap under it. A record's own actions stay with the
  record in its drawer.
- **Responsive**: breakpoint `md` (768px) switches the phone card/sheet
  behaviour. At 375 and 390px nothing scrolls sideways (except a deliberate
  board scroller, which keeps its scrollbar visible), every desktop action has
  a touch path, and the first screen shows the start of the content.

## The Opportunities pilot

`/crm/opportunities` demonstrates the system:

- `PageContainer` + `PageHeader` with the single Create action; a summary row of
  `StatCard`s (desktop only, so a phone's first screen is the deals).
- Kanban and list share one URL-backed state (`view`, `q`, `stage`, `owner`,
  plus page/size/sort): filters survive refresh, sharing and returning from a
  record; "Clear filters" appears while one is applied.
- The list is a real `DataTable`: search, filters, phone filter sheet, sort,
  paging, count, states and phone cards. The board reuses the same controls and
  its own empty/loading/error feedback.
- Stages are shown by one shared visual (`opportunity-stage.ts`) in the badge,
  the column marker and the card stripe; the board's stage select offers only
  the moves the lifecycle allows, which is also the touch/keyboard path for
  dragging.
- Records open in `RouteDrawer` child routes that keep the list's query and
  offer record actions, inline details, activities and history.
- The create dialog is the shared CRM form dialog; its fields are the shared
  `#components/ui` controls with labels and required markers.

## Conventions for the next page

1. Start from the matching UI reference page and the UI baseline; copy its
   composition before writing anything.
2. Compose `PageContainer` + `PageHeader`; one primary action; Create only in
   the header.
3. Use `DataTable` for any list and keep its state in the URL. Add
   `useTableUrlState` when the list pages or sorts.
4. Reuse `StatusBadge`, `RowActions`, `RecordLink`, `StatCard`, `Empty`,
   `Loading`, `PendingButton`, `Alert` before composing anything new.
5. Check `client/components/ui/` for a primitive; add a missing one with
   `pnpm exec shadcn add`, never by hand.
6. Style only with semantic tokens from the theme; if the look must change,
   change the token, not the page.
7. Put every visible string in both locale files.
8. Verify at 1440px and 390px, in light and dark, then run `pnpm lint` (which
   includes the UI checker) before delivering.

## Known gaps (follow-ups, deliberately not in this pilot)

- The two theme presets repeat most declarations; a base file with preset
  overrides would remove the drift. The preset files are pinned by
  `tests/client/theme-tokens.test.ts`, so that refactor changes the test
  contract and belongs to its own change.
- The compact preset still shifts spacing on the first paint when no preset is
  saved yet (the boot script restores a saved one only).
- `CrmFormDialog`, `CrmRowActionButtons` and `CrmDetailDialog` in
  `client/pages/crm/shared.tsx` now use the shared field, pending and alert
  pieces, but they are still local dialogs; each CRM page should move its
  create/edit/detail overlays to the route overlays one by one.
- The Polish locale is a partial override: most CRM screens fall back to
  English. Full Polish coverage is planned per module.
- The compact preset's 32px touch floor is the mobile minimum; a 44px target
  for primary actions on phones is still worth measuring.
