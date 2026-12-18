# Google Calendar Sync plugin — full bidirectional sync

Status: implementation specification for `feat/google-calendar-sync`.
Target application: NocoBase CRM 3.0.0-beta.1.

## 1. Goal and boundary

Implement a separately registered local NocoBase plugin at
`packages/app-plugin-google-calendar-sync` that connects each user to one or more Google accounts and synchronizes selected Google calendars with the application's Planner.

This is **two-way synchronization**, not a one-time import/export, an ICS link, or a button that opens Google Calendar.

The plugin owns OAuth, calendar account connections, Google API access, event mirroring, webhook channels, incremental sync state, retry/reconciliation, and its own settings UI. It must not duplicate CRM tasks. It must integrate with Planner's schedule-block contract from `feat/planner-clickup-style`; if the two branches are developed separately, keep the adapter boundary explicit and stack/merge the integration after the schedule-block contract is agreed.

The Google Calendar connection must still work for ordinary calendar events when no CRM task is linked. A task block and a Google event are different domain objects connected by an explicit mapping.

## 2. Plugin packaging and registration

Follow the local plugin structure already used by
`packages/app-plugin-ai-data-privacy-guard`:
- package manifest with exports, peer dependencies and build/test scripts;
- `server/plugin.ts` using `defineServerPlugin`, migrations, locales, service providers and routes;
- `client/plugin.ts` using `defineClientPlugin`, locales and routes;
- register the client plugin in `client/plugins.ts`;
- register the server plugin in `server/plugins.ts`;
- declare `@nocobase/app-plugin-google-calendar-sync: workspace:*` in the application manifest;
- place shared plugin files under the plugin package, not in generated directories.

Use a personal settings route for a user's accounts/calendars. Add system settings only for administrator-level diagnostics/configuration that is safe to expose; OAuth secrets belong in server environment/secret configuration, never a browser form.

Do not assume the empty AI privacy plugin is an implementation template for OAuth itself. Follow the app's NocoBase 3 plugin Skill and the package-specific AGENTS instructions.

## 3. OAuth and credential security

Use Google's server-side OAuth 2.0 authorization-code flow:
- Generate and persist a high-entropy, one-time `state` bound to the signed-in user and callback; expire it and reject replay/CSRF attempts.
- Request offline access so the server can refresh access tokens without an open browser session.
- Request the minimum scopes that support the promised functionality:
  - `https://www.googleapis.com/auth/calendar.events` for two-way event access;
  - `https://www.googleapis.com/auth/calendar.calendarlist.readonly` to enumerate the user's calendars.
- Do not request broad account scopes such as Gmail or full Google profile unless an explicitly justified feature needs them.
- Store refresh/access credentials encrypted at rest using an application-managed secret/encryption facility. Never store provider tokens in localStorage, expose them in API responses/logs, or return them to the client.
- Handle refresh-token rotation/absence safely; an OAuth reconnect must replace credentials without leaving the account in a half-connected state.
- Disconnect revokes or invalidates the stored connection, deletes/neutralizes tokens and stops watch channels. Do not delete the user's actual Google events as a side effect of disconnect.

Configuration is server-side and must have a setup guide for:
- `GOOGLE_CALENDAR_CLIENT_ID`;
- `GOOGLE_CALENDAR_CLIENT_SECRET`;
- `GOOGLE_CALENDAR_REDIRECT_URI`;
- externally reachable HTTPS webhook base URL;
- the app's configured credential-encryption secret/key facility.

Never commit credentials or add real secrets to tests.

## 4. Data model

Use plugin-owned migrations and tables, with a clear ownership boundary and foreign keys where supported.

### 4.1 Google accounts and calendars

`googleCalendarAccounts`:
- internal id, NocoBase user id, Google account email/subject;
- encrypted refresh token (and only the minimum token metadata needed);
- granted scopes, connection status, timestamps and non-secret last error code.

Support multiple Google accounts per NocoBase user.

`googleCalendarCalendars`:
- account id, provider calendar id, display name/summary, timezone, access role;
- selected/enabled flag and per-user default-calendar flag;
- sync status and timestamps.

Enforce a unique account/calendar identity and one default writable calendar per user's configured selection. Treat read-only calendars as read-only in the UI and API.

### 4.2 Event mirror and mappings

`googleCalendarEvents` is the local mirror of provider events:
- owning user/account/calendar and provider event id;
- provider ETag, status and updated time;
- summary, description, location, start/end, all-day marker, timezone;
- recurrence/master/instance identifiers where applicable;
- attendee and visibility/transparency metadata needed by Planner;
- deletion/tombstone state and last sync direction/source.

Use a unique provider identity (account/calendar/event id), preserve provider ETags, and distinguish cancelled events from physically absent data.

Create an explicit mapping between provider events and local domain objects. A mapping may reference a Planner schedule block and/or a CRM task, but never make the task ID equal to the Google event ID. A single Google event must not be copied as multiple independent events for the same selected account/calendar.

### 4.3 Sync state and watch channels

Persist per-calendar synchronization state:
- current `nextSyncToken`;
- last successful full/incremental sync;
- pagination/checkpoint state where needed;
- last sync error/retry time.

Persist watch-channel state:
- channel id, resource id, channel token/hash, calendar id and account id;
- expiration, status and renewal time.

Keep sync state per calendar, not one global token for all calendars.

## 5. Synchronization engine

### 5.1 Initial full sync

For each enabled calendar:
1. Read all event pages using `events.list`.
2. Continue through every `nextPageToken`.
3. Upsert events idempotently by provider identity.
4. Store `nextSyncToken` only after the final page has been processed successfully.
5. Do not mark the calendar synchronized after a partial/failed page sequence.

Handle all-day events, timed events, cancelled events, recurrence masters and instances, event updates and pagination explicitly.

### 5.2 Incremental sync

Use Google's incremental synchronization protocol:
- send the stored `syncToken` with the same compatible query parameters used for the full sync;
- process all pages and deleted/cancelled event records;
- persist the replacement `nextSyncToken` only after all pages commit;
- on HTTP 410 (expired/invalid sync token), safely rebuild the mirror with a new full sync and replace the old token only after success.

Do not silently treat 410 as an empty calendar. Do not lose events when a page fails midway. Use transactions/checkpoints and retryable jobs so replaying a page is idempotent.

### 5.3 Push notifications and reconciliation

Create one `events.watch` channel per enabled calendar using an externally reachable HTTPS webhook:
- validate channel id, resource id, token and expected calendar/account mapping;
- handle the initial `sync` notification;
- treat `exists`/change notifications as a signal to enqueue a sync pull — the notification is not the event payload;
- renew channels before expiry and stop old channels when replacing/disconnecting;
- tolerate duplicate, delayed, missing and out-of-order notifications.

Push is an optimization, not the sole consistency mechanism. Add scheduled periodic incremental reconciliation and retries using the app's existing scheduler/job infrastructure. A calendar must eventually converge even when a notification is missed or webhook delivery is temporarily unavailable.

The webhook must not trust a provider-supplied calendar/user id without validating it against the persisted channel record. Rate-limit and make webhook processing idempotent.

## 6. Two-way event writes and conflict handling

### 6.1 Application to Google

When a user creates/edits/moves/resizes a Planner calendar event or a mapped schedule block:
- create/update the corresponding Google event in the selected writable calendar;
- persist the provider event id and ETag mapping;
- use private extended properties (or another provider-supported correlation mechanism) for stable local identity where appropriate;
- preserve recurrence, attendee, privacy and conference fields that the app does not own;
- do not create an additional Google event on every retry.

Deletes must be explicit and reversible where the UX permits. Deleting a Planner mapping/block must not delete its linked CRM task. Define user-visible confirmation and tombstone behavior for deleting an actual Google event.

### 6.2 Google to application

When the incremental sync sees a provider-side create/update/delete:
- update the event mirror;
- update the corresponding Planner event/block where a mapping exists;
- surface new unlinked events in Planner;
- mark deleted events as cancelled/deleted and remove them from active time-grid rendering;
- never delete the underlying CRM task because a Google event was deleted.

Changes to Google-owned fields must not overwrite task title/status/deadline unless those fields are explicitly part of the task-event mapping contract.

### 6.3 Loops, duplicates and concurrent edits

Prevent echo loops with explicit source/version metadata, mapping identity, ETags and sync-origin tracking. Do not use a fragile time-window-only heuristic.

Use conditional updates where provider ETags allow them. When both sides changed since the last sync, keep both versions or surface a clear conflict decision; do not silently discard the newer user edit. Retries must be idempotent.

## 7. Calendar and Planner behavior

Personal settings:
- connect/disconnect account;
- show connected account identity and authorization status;
- list calendars and their access role;
- select calendars to show in Planner;
- choose the default writable calendar;
- show last successful sync, pending sync, and actionable error/reconnect status.

Planner:
- display selected Google events alongside CRM tasks and schedule blocks;
- visually distinguish provider events, CRM task blocks and all-day items;
- click event opens details with provider fields the user is allowed to see;
- create an event from a grid slot and choose calendar, duration, attendees, location, description, reminders, visibility and transparency as supported;
- when scheduling a task block, create/update the mapped event only according to the agreed Planner mapping policy;
- support events created externally in Google appearing without manual import.

The `Meetings with` filter must respect both Google calendar ACLs and NocoBase access. Do not leak private event titles, attendee lists or descriptions to a user who is only allowed to know the calendar is busy.

## 8. Permissions, privacy and operational safeguards

- Every account, calendar, event and sync-status API route authenticates and verifies that the requesting NocoBase user owns the connection, unless an explicit administrator diagnostic grant permits otherwise.
- Do not use frontend visibility as the only isolation control.
- Encrypt tokens at rest; redact OAuth codes, access/refresh tokens, webhook tokens and sensitive event details from logs.
- Do not send event bodies or attendee details to AI agents by default.
- Respect Google read-only/free-busy/private event semantics and NocoBase's per-user visibility.
- Do not log full descriptions, locations or participant emails in sync diagnostics.
- Implement bounded retries with backoff, dead-letter/error visibility and manual retry.
- Disconnect must stop watches and prevent future sync jobs for that account.
- Calendar deletion/revocation must not orphan or delete unrelated CRM task records.

## 9. End-to-end acceptance criteria

Use deterministic Google API/OAuth test doubles in CI and an optional isolated sandbox account for a manual live test. Never require real user tokens for standard tests.

1. User can complete OAuth code flow; invalid/replayed state is rejected.
2. Refresh token is encrypted and never returned to client/logs.
3. User can connect multiple Google accounts and select calendars.
4. Full sync traverses all pages and persists the next token only after success.
5. Incremental sync applies creates, updates and deletions idempotently.
6. HTTP 410 triggers a safe full resync without losing the last consistent mirror.
7. Push channel initial sync, event notification, duplicate notification, expiry, renewal and stop are tested.
8. Missed webhooks are recovered by periodic reconciliation.
9. App-created event appears once in Google; app edit/move/resize updates that event rather than duplicating it.
10. Google-created event appears in Planner; Google edit updates it; Google delete removes it from active Planner display.
11. Deleting a Google event never deletes the linked CRM task.
12. Concurrent app/provider edits are handled with ETag/version conflict behavior.
13. All-day events, recurring events, time zones and Europe/Warsaw DST transitions are covered.
14. Private/read-only calendar permissions and cross-user API isolation are enforced.
15. Disconnect stops channels/jobs and removes provider credentials safely.
16. Existing CRM and Planner E2E tests remain green.

## 10. Implementation order

1. Read the NocoBase 3 plugin development Skill and this package's AGENTS guidance.
2. Confirm host credential encryption/secret-store APIs and scheduler contracts before schema/code.
3. Create plugin manifests, registrations, migrations, service provider and routes.
4. Implement OAuth and account/calendar settings with server-side token custody.
5. Implement full/incremental sync, per-calendar tokens, webhooks, channel renewal and periodic reconciliation.
6. Implement bidirectional event writes, explicit Planner mappings and conflict/loop protection.
7. Add server tests, migration rollback tests, client tests and Playwright E2E.
8. Add an installation/setup runbook for the Google Cloud project, Calendar API, OAuth client, redirect URI and public HTTPS webhook.
9. Run targeted checks and the consuming app build; report any Google Cloud configuration or live-provider behavior that was not exercised.

## 11. Official Google API references

- [Server-side OAuth 2.0](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Google Calendar API authorization scopes](https://developers.google.com/workspace/calendar/api/auth)
- [Synchronize resources efficiently (sync tokens and 410)](https://developers.google.com/workspace/calendar/api/guides/sync)
- [Push notifications and watch channels](https://developers.google.com/workspace/calendar/api/guides/push)
- [Events: list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
- [Events: insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)
- [Events: watch](https://developers.google.com/workspace/calendar/api/v3/reference/events/watch)
- [Channels: stop](https://developers.google.com/workspace/calendar/api/v3/reference/channels/stop)
