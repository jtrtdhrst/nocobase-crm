# Google Calendar Sync

Two-way synchronization between Google Calendar and the CRM Planner. Each person
connects their own Google accounts; tokens never leave the server.

## What it owns

- Server-side OAuth 2.0 authorization-code flow, one-time state, offline access.
- Encrypted refresh/access token custody through the host secrets facility.
- Full and incremental (`syncToken`) pull sync with per-calendar checkpoints,
  `410` recovery, retries and periodic reconciliation.
- `events.watch` push channels; a notification only marks a calendar pending.
- Explicit Google-event to CRM-task mappings with conflict and echo protection.
- App-side event create/update/delete pushed to the selected writable calendar.
- A personal settings page (`/me/google-calendar`) and a calendar page
  (`/crm/calendar`).

## Google Cloud setup

1. Create a project in the Google Cloud console and enable the **Google
   Calendar API**.
2. Configure the OAuth consent screen (external or internal). The plugin needs
   only these scopes:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
3. Create an OAuth client of type **Web application** and add an authorized
   redirect URI that is exactly `GOOGLE_CALENDAR_REDIRECT_URI`, for example
   `https://crm.example.com/main/api/googleCalendarSync/oauth/callback`.
4. Make the push endpoint reachable over public HTTPS. Google calls
   `<GOOGLE_CALENDAR_WEBHOOK_BASE_URL>/api/googleCalendarSync/webhook`; the base
   URL includes any deployment base path, for example
   `https://crm.example.com/main`.

## Configuration

| Variable                                                         | Meaning                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------- |
| `GOOGLE_CALENDAR_CLIENT_ID`                                      | OAuth client id.                                           |
| `GOOGLE_CALENDAR_CLIENT_SECRET`                                  | OAuth client secret. Keep it server-side.                  |
| `GOOGLE_CALENDAR_REDIRECT_URI`                                   | Must match the authorized redirect URI exactly.            |
| `GOOGLE_CALENDAR_WEBHOOK_BASE_URL`                               | Public HTTPS base URL Google calls.                        |
| `GOOGLE_CALENDAR_SETTINGS_PATH`                                  | Optional; defaults to `/me/google-calendar`.               |
| `GOOGLE_CALENDAR_SYNC_INTERVAL_MS`                               | Optional reconciliation interval; default 5 minutes.       |
| `GOOGLE_CALENDAR_WATCH_RENEW_BEFORE_MS`                          | Optional renewal window; default 6 hours.                  |
| `GOOGLE_CALENDAR_MAX_RETRIES`, `…RETRY_BASE_MS`, `…RETRY_MAX_MS` | Optional retry policy.                                     |
| `GOOGLE_CALENDAR_WEBHOOK_DEBOUNCE_MS`                            | Optional duplicate-notification window; default 5 seconds. |
| `GOOGLE_CALENDAR_WEBHOOK_RATE_LIMIT_MAX`, `…WINDOW_MS`           | Optional per-client webhook bound; default 120 per minute. |
| `GOOGLE_CALENDAR_API_BASE_URL`, `…TOKEN_URL`, `…REVOKE_URL`      | Test-only overrides for deterministic doubles.             |

Credentials are sealed with the application's `secrets` configuration
(`SECRETS_KEYS` or the `secrets` section of `config.yml`). Without configured
keys the settings page reports that credentials cannot be stored, and no
connection is possible.

## Mapping contract

A mapping connects one mirrored Google event to one local domain object. This
branch implements `crmTask`:

| Google field     | CRM task field |
| ---------------- | -------------- |
| `summary`        | `subject`      |
| `description`    | `description`  |
| `start.dateTime` | `dueAt`        |

Task status, relations and ownership are never written from Google. Deleting a
Google event tombstones the event and leaves the task. A pending conflict is
settled from the calendar page by accepting Google's version or keeping the
local one. A `scheduleBlock` target is accepted by the adapter contract but not
registered until the Planner schedule-block model exists on the branch.

## Operations

- The `app.google-calendar-sync` schedule rule runs every minute: it renews or
  creates watch channels and syncs due calendars.
- A failure stays on its calendar with exponential backoff; the mirror and the
  last sync token are kept until a complete pass succeeds.
- Disconnect stops channels, revokes the credential at Google when possible and
  clears the stored tokens. Google events and CRM tasks are not deleted.
- Diagnostics show codes and states only: event bodies, descriptions,
  attendees and tokens are never logged by the plugin.
