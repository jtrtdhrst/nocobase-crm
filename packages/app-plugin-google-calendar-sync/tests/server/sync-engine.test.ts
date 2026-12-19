import { createDatabaseTest } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

import { GoogleApiError } from '../../server/services/google-client.js';
import {
  createAccount,
  createCalendar,
  createHarness,
  googleEvent,
  migrationSources,
  type Harness,
} from '../helpers/harness.js';

const test = createDatabaseTest({ migrations: migrationSources });

async function stateOf(
  harness: Harness,
  calendarId: string | number,
): Promise<{
  nextSyncToken: string | null;
  pageToken: string | null;
  retryCount: number;
  lastError: string | null;
}> {
  const state = await harness.database
    .repository('googleCalendarSyncStates')
    .findOne({ filter: { calendarId } });
  if (!state) throw new Error('No sync state');
  return state as unknown as {
    nextSyncToken: string | null;
    pageToken: string | null;
    retryCount: number;
    lastError: string | null;
  };
}

test('a full sync stores the token only after the last page and resumes from its checkpoint', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);

  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextPageToken: 'page-2' },
    new GoogleApiError(503, 'backendError', 'unavailable'),
  ];
  await expect(
    harness.service.syncCalendar('user-1', String(calendar.id)),
  ).rejects.toThrow();

  const firstPass = await database
    .repository('googleCalendarEvents')
    .findMany({ filter: { calendarId: calendar.id } });
  expect(firstPass.map((event) => event.providerEventId)).toEqual(['e1']);
  const failedState = await stateOf(harness, calendar.id);
  expect(failedState.nextSyncToken).toBeNull();
  expect(failedState.pageToken).toBe('page-2');
  expect(failedState.retryCount).toBe(1);

  harness.google.listResponses = [
    { items: [googleEvent('e2')], nextSyncToken: 'sync-1' },
  ];
  const result = await harness.service.syncCalendar(
    'user-1',
    String(calendar.id),
  );
  expect(result).toEqual({ applied: 1, mode: 'full' });
  expect(harness.google.listCalls.at(-1)?.pageToken).toBe('page-2');

  const events = await database
    .repository('googleCalendarEvents')
    .findMany({ filter: { calendarId: calendar.id } });
  expect(events.map((event) => event.providerEventId).sort()).toEqual([
    'e1',
    'e2',
  ]);
  const syncedState = await stateOf(harness, calendar.id);
  expect(syncedState.nextSyncToken).toBe('sync-1');
  expect(syncedState.pageToken).toBeNull();
  expect(syncedState.retryCount).toBe(0);
});

test('incremental sync applies creates, updates and deletions idempotently', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);

  harness.google.listResponses = [
    {
      items: [googleEvent('e1'), googleEvent('e2')],
      nextSyncToken: 'sync-1',
    },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));

  harness.google.listResponses = [
    {
      items: [
        googleEvent('e1', {
          etag: 'etag-e1-2',
          summary: 'Updated in Google',
        }),
        googleEvent('e2', { status: 'cancelled', etag: 'etag-e2-2' }),
        googleEvent('e3'),
      ],
      nextSyncToken: 'sync-2',
    },
  ];
  const result = await harness.service.syncCalendar(
    'user-1',
    String(calendar.id),
  );
  expect(result.mode).toBe('incremental');
  expect(harness.google.listCalls.at(-1)?.syncToken).toBe('sync-1');

  const events = await database
    .repository('googleCalendarEvents')
    .findMany({ filter: { calendarId: calendar.id } });
  const byProviderId = new Map(
    events.map((event) => [event.providerEventId, event]),
  );
  expect(byProviderId.get('e1')?.summary).toBe('Updated in Google');
  expect(byProviderId.get('e2')?.deleted).toBe(true);
  expect(byProviderId.get('e3')?.deleted).toBe(false);
  expect((await stateOf(harness, calendar.id)).nextSyncToken).toBe('sync-2');

  // Replaying the same provider event upserts instead of duplicating it.
  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-3' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const afterReplay = await database
    .repository('googleCalendarEvents')
    .findMany({ filter: { calendarId: calendar.id } });
  expect(
    afterReplay.filter((event) => event.providerEventId === 'e1'),
  ).toHaveLength(1);
});

test('an expired sync token rebuilds the mirror and keeps it until the rebuild succeeds', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);

  harness.google.listResponses = [
    {
      items: [googleEvent('e1'), googleEvent('e2')],
      nextSyncToken: 'sync-1',
    },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));

  // 410, then the first full page fails: the old mirror survives untouched.
  harness.google.listResponses = [
    new GoogleApiError(410, 'gone', 'Sync token is no longer valid'),
    new GoogleApiError(503, 'backendError', 'unavailable'),
  ];
  await expect(
    harness.service.syncCalendar('user-1', String(calendar.id)),
  ).rejects.toThrow();
  const surviving = await database
    .repository('googleCalendarEvents')
    .findMany({ filter: { calendarId: calendar.id } });
  expect(
    surviving
      .filter((event) => !event.deleted)
      .map((event) => event.providerEventId),
  ).toEqual(['e1', 'e2']);
  const resetState = await stateOf(harness, calendar.id);
  expect(resetState.nextSyncToken).toBeNull();

  // The next full pass is authoritative: e2 is gone from Google.
  harness.clock.advance(60_000);
  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-2' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const rebuilt = await database
    .repository('googleCalendarEvents')
    .findMany({ filter: { calendarId: calendar.id } });
  const byProviderId = new Map(
    rebuilt.map((event) => [event.providerEventId, event]),
  );
  expect(byProviderId.get('e1')?.deleted).toBe(false);
  expect(byProviderId.get('e2')?.deleted).toBe(true);
  expect((await stateOf(harness, calendar.id)).nextSyncToken).toBe('sync-2');
});

test('each calendar keeps its own sync token', async ({ database }) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const primary = await createCalendar(harness, account);
  const second = await createCalendar(harness, account, {
    providerCalendarId: 'second@example.test',
    summary: 'Second',
    defaultWritable: false,
  });

  harness.google.listResponses = [
    { items: [googleEvent('p1')], nextSyncToken: 'token-primary' },
  ];
  await harness.service.syncCalendar('user-1', String(primary.id));
  harness.google.listResponses = [
    { items: [googleEvent('s1')], nextSyncToken: 'token-second' },
  ];
  await harness.service.syncCalendar('user-1', String(second.id));

  expect((await stateOf(harness, primary.id)).nextSyncToken).toBe(
    'token-primary',
  );
  expect((await stateOf(harness, second.id)).nextSyncToken).toBe(
    'token-second',
  );
});
