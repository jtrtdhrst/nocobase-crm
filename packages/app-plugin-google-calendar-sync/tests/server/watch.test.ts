import { createDatabaseTest } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

import { GoogleOAuthService } from '../../server/services/oauth.js';
import { GoogleCalendarWatchService } from '../../server/services/watch.js';
import {
  createAccount,
  createCalendar,
  createHarness,
  migrationSources,
  type Harness,
} from '../helpers/harness.js';

const test = createDatabaseTest({ migrations: migrationSources });

function setup(harness: Harness) {
  const oauth = new GoogleOAuthService({
    database: harness.database,
    client: harness.google,
    cipher: harness.cipher,
    config: harness.config,
    clock: () => harness.clock.now,
  });
  const pending: string[] = [];
  const watch = new GoogleCalendarWatchService({
    database: harness.database,
    client: harness.google,
    oauth,
    clock: () => harness.clock.now,
    config: harness.config,
    markPending: async (calendarId) => {
      pending.push(String(calendarId));
    },
  });
  return { oauth, watch, pending };
}

test('a push notification is validated against the channel and treated as a pull signal', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  harness.google.watchResponse = {
    id: 'channel-1',
    resourceId: 'resource-1',
    expiration: String(harness.clock.now.getTime() + 7 * 86_400_000),
  };
  const { watch, pending } = setup(harness);
  await watch.ensureWatch(calendar.id);

  const channel = harness.google.watchCalls[0]!;
  const headers = {
    channelId: channel.body.id,
    resourceId: 'resource-1',
    channelToken: channel.body.token,
    resourceState: 'exists',
    messageNumber: '1',
  };

  // The initial handshake is acknowledged without a pull.
  await expect(
    watch.handleWebhook({ ...headers, resourceState: 'sync' }),
  ).resolves.toEqual({ calendarId: String(calendar.id), duplicate: false });
  expect(pending).toEqual([]);

  await expect(watch.handleWebhook(headers)).resolves.toEqual({
    calendarId: String(calendar.id),
    duplicate: false,
  });
  expect(pending).toEqual([String(calendar.id)]);

  // The same message number and a repeat inside the debounce window do not signal twice.
  await expect(watch.handleWebhook(headers)).resolves.toMatchObject({
    duplicate: true,
  });
  await expect(
    watch.handleWebhook({ ...headers, messageNumber: '2' }),
  ).resolves.toMatchObject({ duplicate: true });
  expect(pending).toEqual([String(calendar.id)]);

  harness.clock.advance(10_000);
  await expect(
    watch.handleWebhook({ ...headers, messageNumber: '3' }),
  ).resolves.toMatchObject({ duplicate: false });
  expect(pending).toHaveLength(2);
});

test('an unknown channel or a wrong token is refused without touching a calendar', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  const { watch, pending } = setup(harness);
  await watch.ensureWatch(calendar.id);
  const channel = harness.google.watchCalls[0]!;

  await expect(
    watch.handleWebhook({
      channelId: 'missing',
      channelToken: channel.body.token,
      resourceState: 'exists',
    }),
  ).rejects.toMatchObject({ code: 'WEBHOOK_INVALID' });
  await expect(
    watch.handleWebhook({
      channelId: channel.body.id,
      channelToken: 'wrong',
      resourceState: 'exists',
    }),
  ).rejects.toMatchObject({ code: 'WEBHOOK_INVALID' });
  expect(pending).toEqual([]);
});

test('channels renew before expiry, and expired ones are closed and re-signalled', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  harness.google.watchResponse = {
    id: 'channel-renew-1',
    resourceId: 'resource-1',
    expiration: String(harness.clock.now.getTime() + 7 * 86_400_000),
  };
  const { watch, pending } = setup(harness);
  await watch.ensureWatch(calendar.id);
  expect(harness.google.watchCalls).toHaveLength(1);

  // Far from expiry: nothing is recreated.
  await watch.renewDue();
  expect(harness.google.watchCalls).toHaveLength(1);

  // Inside the renewal window: the old channel is stopped and a new one created.
  harness.clock.advance(7 * 86_400_000 - harness.config.watchRenewBeforeMs + 1);
  harness.google.watchResponse = {
    id: 'channel-renew-2',
    resourceId: 'resource-2',
    expiration: String(harness.clock.now.getTime() + 7 * 86_400_000),
  };
  await watch.renewDue();
  expect(harness.google.watchCalls).toHaveLength(2);
  expect(harness.google.stopped.map((channel) => channel.id)).toEqual([
    harness.google.watchCalls[0]!.body.id,
  ]);
  const active = await database
    .repository('googleCalendarWatchChannels')
    .findMany({ filter: { status: 'active' } });
  expect(active.map((row) => row.channelId)).toEqual([
    harness.google.watchCalls[1]!.body.id,
  ]);

  // Past expiry with a failed renewal: the channel closes and the calendar is marked pending.
  harness.google.failWatch = new Error('provider down') as never;
  harness.clock.advance(8 * 86_400_000);
  await watch.renewDue();
  const rows = await database
    .repository('googleCalendarWatchChannels')
    .findMany({});
  expect(rows.some((row) => row.status === 'expired')).toBe(true);
  expect(pending).toContain(String(calendar.id));
});
