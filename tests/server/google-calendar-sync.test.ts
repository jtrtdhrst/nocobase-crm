// @vitest-environment node
import { afterAll, expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import { findUndeclaredApiRoutes } from '@nocobase/app-server/router';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { googleCalendarSyncServiceToken } from '@nocobase/app-plugin-google-calendar-sync/server/tokens';
import { createStandaloneServer } from '../../server/standalone.js';
import { startFakeGoogleServer } from '../helpers/fake-google-server.js';

const google = await startFakeGoogleServer();
process.env.GOOGLE_CALENDAR_CLIENT_ID = 'test-client';
process.env.GOOGLE_CALENDAR_CLIENT_SECRET = 'test-secret';
process.env.GOOGLE_CALENDAR_REDIRECT_URI =
  'http://localhost/api/googleCalendarSync/oauth/callback';
process.env.GOOGLE_CALENDAR_WEBHOOK_BASE_URL = 'https://app.example.test';
process.env.GOOGLE_CALENDAR_API_BASE_URL = `${google.baseUrl}/calendar/v3`;
process.env.GOOGLE_CALENDAR_TOKEN_URL = `${google.baseUrl}/token`;
process.env.GOOGLE_CALENDAR_REVOKE_URL = `${google.baseUrl}/revoke`;

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
    secrets: { keys: [{ version: 1, key: 'ab'.repeat(32) }] },
  },
});

afterAll(async () => {
  await google.close();
});

interface EventBody {
  id: string;
  providerEventId: string;
  summary: string | null;
  mappings: Array<{ id: string; targetId: string; conflictState: string }>;
}

const json = async <T>(response: Response): Promise<T> =>
  (await response.json()) as T;

const origin = { origin: 'http://localhost' };

test(
  'connect, sync, map, webhook reconcile, isolation and disconnect',
  { timeout: 180_000 },
  async ({ app, database, testApp }) => {
    expect(findUndeclaredApiRoutes(app)).toEqual([]);

    // Anonymous callers are refused before anything else.
    expect((await testApp.request('/googleCalendarSync/status')).status).toBe(
      401,
    );

    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

    // OAuth start returns Google's consent URL; the state is one-time.
    const start = await admin.fetch('/googleCalendarSync/oauth/start', {
      method: 'POST',
      headers: origin,
    });
    expect(start.status).toBe(200);
    const startBody = await json<{ data: { authorizationUrl: string } }>(start);
    const state = new URL(startBody.data.authorizationUrl).searchParams.get(
      'state',
    );
    expect(state).toBeTruthy();

    const callback = await testApp.request(
      `/googleCalendarSync/oauth/callback?code=code-1&state=${encodeURIComponent(state!)}`,
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toContain(
      'googleCalendar=connected',
    );

    const replay = await testApp.request(
      `/googleCalendarSync/oauth/callback?code=code-1&state=${encodeURIComponent(state!)}`,
    );
    expect(replay.headers.get('location')).toContain('googleCalendar=error');

    // The account view carries no credential or sealed value.
    const accountsResponse = await admin.fetch('/googleCalendarSync/accounts');
    expect(accountsResponse.status).toBe(200);
    const accountsText = await accountsResponse.text();
    expect(accountsText).toContain('primary@example.test');
    expect(accountsText).not.toContain('access-token');
    expect(accountsText).not.toContain('refresh-token');
    expect(accountsText).not.toContain('sealed');

    // A second Google account connects independently, and reconnecting an
    // existing one replaces its credentials without adding a row.
    google.setCalendarItems([
      {
        id: 'second@example.test',
        summary: 'Second',
        timeZone: 'Europe/Warsaw',
        accessRole: 'owner',
        primary: true,
      },
    ]);
    const startSecond = await admin.fetch('/googleCalendarSync/oauth/start', {
      method: 'POST',
      headers: origin,
    });
    const secondState = new URL(
      (await json<{ data: { authorizationUrl: string } }>(startSecond)).data
        .authorizationUrl,
    ).searchParams.get('state');
    await testApp.request(
      `/googleCalendarSync/oauth/callback?code=code-2&state=${encodeURIComponent(secondState!)}`,
    );
    const twoAccounts = await json<{
      data: Array<{ id: string; email: string }>;
    }>(await admin.fetch('/googleCalendarSync/accounts'));
    expect(twoAccounts.data).toHaveLength(2);
    const firstAccount = twoAccounts.data.find(
      (account) => account.email === 'primary@example.test',
    )!;

    google.setCalendarItems([
      {
        id: 'primary@example.test',
        summary: 'Primary',
        timeZone: 'Europe/Warsaw',
        accessRole: 'owner',
        primary: true,
      },
    ]);
    const reconnectStart = await admin.fetch(
      `/googleCalendarSync/oauth/start?accountId=${firstAccount.id}`,
      { method: 'POST', headers: origin },
    );
    const reconnectState = new URL(
      (await json<{ data: { authorizationUrl: string } }>(reconnectStart)).data
        .authorizationUrl,
    ).searchParams.get('state');
    const reconnectCallback = await testApp.request(
      `/googleCalendarSync/oauth/callback?code=code-3&state=${encodeURIComponent(reconnectState!)}`,
    );
    expect(reconnectCallback.headers.get('location')).toContain(
      'googleCalendar=connected',
    );
    const stillTwo = await json<{ data: Array<{ id: string; email: string }> }>(
      await admin.fetch('/googleCalendarSync/accounts'),
    );
    expect(stillTwo.data).toHaveLength(2);

    // The second connection is independent: disconnecting it leaves the first.
    const secondAccount = stillTwo.data.find(
      (account) => account.email === 'second@example.test',
    )!;
    const disconnectSecond = await admin.fetch(
      `/googleCalendarSync/accounts/${secondAccount.id}/disconnect`,
      { method: 'POST', headers: origin },
    );
    expect(disconnectSecond.status).toBe(204);

    const calendarsBody = await json<{
      data: Array<{
        id: string;
        accountEmail: string;
        accessRole: string;
        enabled: boolean;
      }>;
    }>(await admin.fetch('/googleCalendarSync/calendars'));
    const primary = calendarsBody.data.find(
      (calendar) =>
        calendar.accountEmail === 'primary@example.test' &&
        calendar.accessRole === 'owner',
    );
    expect(primary?.enabled).toBe(true);
    const holidays = calendarsBody.data.find(
      (calendar) => calendar.accessRole === 'reader',
    );
    expect(holidays?.enabled).toBe(false);

    // Full sync across two pages, then the mirror is readable through the API.
    google.script(
      {
        items: [
          {
            id: 'g-1',
            etag: 'etag-g-1',
            status: 'confirmed',
            updated: '2026-12-19T09:00:00.000Z',
            summary: 'Kickoff',
            start: { dateTime: '2026-12-20T09:00:00+01:00' },
            end: { dateTime: '2026-12-20T10:00:00+01:00' },
          },
        ],
        nextPageToken: 'page-2',
      },
      {
        items: [
          {
            id: 'g-2',
            etag: 'etag-g-2',
            status: 'confirmed',
            updated: '2026-12-19T09:00:00.000Z',
            summary: 'Review',
            start: { dateTime: '2026-12-21T09:00:00+01:00' },
            end: { dateTime: '2026-12-21T10:00:00+01:00' },
          },
        ],
        nextSyncToken: 'sync-1',
      },
    );
    const sync = await admin.fetch(
      `/googleCalendarSync/calendars/${primary!.id}/sync`,
      { method: 'POST', headers: origin },
    );
    expect(sync.status).toBe(200);
    expect(await json<{ data: { applied: number } }>(sync)).toEqual({
      data: { applied: 2, mode: 'full' },
    });

    // An expired access token is refreshed and re-sealed server-side.
    const accountRow = await database
      .repository('googleCalendarAccounts')
      .findOne({ filter: { email: 'primary@example.test' } });
    await database.repository('googleCalendarAccounts').updateOne({
      filter: { id: Number(accountRow!.id) },
      values: { accessTokenExpiresAt: new Date(Date.now() - 1000) },
    });
    const tokenRequestsBefore = google.tokenRequests;
    google.script({ items: [], nextSyncToken: 'sync-refresh' });
    const refreshSync = await admin.fetch(
      `/googleCalendarSync/calendars/${primary!.id}/sync`,
      { method: 'POST', headers: origin },
    );
    expect(refreshSync.status).toBe(200);
    expect(google.tokenRequests).toBeGreaterThan(tokenRequestsBefore);

    const eventsBody = await json<{ data: EventBody[] }>(
      await admin.fetch('/googleCalendarSync/events'),
    );
    const kickoff = eventsBody.data.find(
      (event) => event.providerEventId === 'g-1',
    );
    expect(kickoff?.summary).toBe('Kickoff');

    // A CRM task owned by the same person can be mapped to the event.
    const task = await database.repository('crmTasks').createOne({
      values: {
        id: 'task-1',
        subject: 'Kickoff task',
        description: null,
        dueAt: new Date('2026-12-20T08:00:00.000Z'),
        status: 'open',
        statusChangedAt: new Date(),
        ownerId: admin.user.id,
        companyId: null,
        opportunityId: null,
        contactId: null,
      },
    });
    const mapping = await admin.fetch('/googleCalendarSync/mappings', {
      method: 'POST',
      headers: { ...origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        eventId: kickoff!.id,
        targetType: 'crmTask',
        targetId: String(task.record.id),
      }),
    });
    expect(mapping.status).toBe(200);

    // Publishing the task creates exactly one Google event for it.
    const publish = await admin.fetch(
      `/googleCalendarSync/tasks/${String(task.record.id)}/publish`,
      { method: 'POST', headers: origin },
    );
    expect(publish.status).toBe(200);
    expect(google.patched).toHaveLength(1);
    expect(google.patched[0]?.eventId).toBe(kickoff!.providerEventId);

    // Deleting the Google side of a mapped event keeps the CRM task.
    const temporary = await json<{ data: EventBody }>(
      await admin.fetch('/googleCalendarSync/events', {
        method: 'POST',
        headers: {
          ...origin,
          'content-type': 'application/json',
          'Idempotency-Key': `delete-flow.${Date.now()}`,
        },
        body: JSON.stringify({
          calendarId: primary!.id,
          summary: 'Temporary event',
          start: '2026-12-22T09:00:00.000Z',
          end: '2026-12-22T10:00:00.000Z',
          taskId: String(task.record.id),
        }),
      }),
    );
    const removed = await admin.fetch(
      `/googleCalendarSync/events/${temporary.data.id}`,
      { method: 'DELETE', headers: origin },
    );
    expect(removed.status).toBe(204);
    expect(google.deleted).toContain(temporary.data.providerEventId);
    expect(
      await database
        .repository('crmTasks')
        .findOne({ filter: { id: String(task.record.id) } }),
    ).toBeTruthy();

    // The scheduled pass creates the watch channel; the webhook is only a signal.
    const service = app.container.resolve(googleCalendarSyncServiceToken);
    await service.tick();
    expect(google.watchRequests).toHaveLength(1);
    const channel = google.watchRequests[0]!;

    const invalid = await testApp.request('/googleCalendarSync/webhook', {
      method: 'POST',
      headers: {
        'x-goog-channel-id': channel.body.id,
        'x-goog-channel-token': 'wrong',
        'x-goog-resource-state': 'exists',
      },
    });
    expect(invalid.status).toBe(404);

    google.script({
      items: [
        {
          id: 'g-1',
          etag: 'etag-g-1-2',
          status: 'confirmed',
          updated: '2026-12-19T10:00:00.000Z',
          summary: 'Kickoff from Google',
          start: { dateTime: '2026-12-20T09:00:00+01:00' },
          end: { dateTime: '2026-12-20T10:00:00+01:00' },
        },
      ],
      nextSyncToken: 'sync-2',
    });
    const webhook = await testApp.request('/googleCalendarSync/webhook', {
      method: 'POST',
      headers: {
        'x-goog-channel-id': channel.body.id,
        'x-goog-resource-id': 'resource-1',
        'x-goog-channel-token': channel.body.token,
        'x-goog-resource-state': 'exists',
        'x-goog-message-number': '1',
      },
    });
    expect(webhook.status).toBe(200);
    await service.reconcile();
    const taskAfter = await database
      .repository('crmTasks')
      .findOne({ filter: { id: 'task-1' } });
    expect(taskAfter?.subject).toBe('Kickoff from Google');

    // Another signed-in person sees none of this connection's data.
    const createUser = await admin.fetch('/users', {
      method: 'POST',
      headers: {
        ...origin,
        'content-type': 'application/json',
        'Idempotency-Key': `${Date.now()}.${crypto.randomUUID()}`,
      },
      body: JSON.stringify({
        name: 'Other person',
        username: 'otherperson',
        email: 'other-person@example.test',
        password: 'Action-test-123!',
        roleScopes: { app: ['member'] },
      }),
    });
    expect(createUser.status).toBe(201);
    const other = await signIn(testApp, {
      username: 'otherperson',
      password: 'Action-test-123!',
    });
    const otherAccounts = await json<{ data: unknown[] }>(
      await other.fetch('/googleCalendarSync/accounts'),
    );
    expect(otherAccounts.data).toEqual([]);
    const otherEvent = await other.fetch(
      `/googleCalendarSync/events/${encodeURIComponent(kickoff!.id)}`,
      {
        method: 'PATCH',
        headers: { ...origin, 'content-type': 'application/json' },
        body: JSON.stringify({ summary: 'Hijack' }),
      },
    );
    expect(otherEvent.status).toBe(404);

    // Disconnect stops the channel and neutralizes the stored credentials.
    const accountId = (
      await json<{ data: Array<{ id: string; email: string }> }>(
        await admin.fetch('/googleCalendarSync/accounts'),
      )
    ).data.find((account) => account.email === 'primary@example.test')!.id;
    const disconnect = await admin.fetch(
      `/googleCalendarSync/accounts/${accountId}/disconnect`,
      { method: 'POST', headers: origin },
    );
    expect(disconnect.status).toBe(204);
    expect(google.stopped).toContain(channel.body.id);
    const afterDisconnect = await json<{
      data: Array<{ id: string; status: string }>;
    }>(await admin.fetch('/googleCalendarSync/accounts'));
    expect(
      afterDisconnect.data.find((account) => account.id === accountId)?.status,
    ).toBe('disconnected');
  },
);
