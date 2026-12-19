import { createDatabaseTest } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

import {
  createAccount,
  createCalendar,
  createHarness,
  googleEvent,
  migrationSources,
  type Harness,
} from '../helpers/harness.js';

const test = createDatabaseTest({ migrations: migrationSources });

async function createTask(harness: Harness): Promise<void> {
  await harness.database.repository('crmTasks').createOne({
    values: {
      id: 'task-1',
      subject: 'Prepare offer',
      description: null,
      dueAt: new Date('2026-12-21T10:00:00.000Z'),
      status: 'open',
      statusChangedAt: harness.clock.now,
      ownerId: 'user-1',
      companyId: null,
      opportunityId: null,
      contactId: null,
    },
  });
}

async function eventIdFor(
  harness: Harness,
  providerEventId: string,
): Promise<string> {
  const event = await harness.database
    .repository('googleCalendarEvents')
    .findOne({ filter: { providerEventId } });
  if (!event) throw new Error('Event missing');
  return String(event.id);
}

test('a mapped task follows Google changes, keeps local edits on conflict and survives a Google delete', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  await createTask(harness);

  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-1' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const eventId = await eventIdFor(harness, 'e1');
  const mapping = await harness.service.createMapping('user-1', {
    eventId,
    targetType: 'crmTask',
    targetId: 'task-1',
  });
  expect(mapping.targetLabel).toBe('Prepare offer');

  // Provider update is applied to the task's mapped fields.
  harness.google.listResponses = [
    {
      items: [
        googleEvent('e1', {
          etag: 'etag-e1-2',
          summary: 'From Google',
          description: 'Google description',
          start: { dateTime: '2026-12-22T10:00:00+01:00' },
          end: { dateTime: '2026-12-22T11:00:00+01:00' },
        }),
      ],
      nextSyncToken: 'sync-2',
    },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const pulled = await harness.database
    .repository('crmTasks')
    .findOne({ filter: { id: 'task-1' } });
  expect(pulled?.subject).toBe('From Google');
  expect(new Date(String(pulled?.dueAt)).toISOString()).toBe(
    '2026-12-22T09:00:00.000Z',
  );

  // Both sides changed: the local edit is kept and a conflict is recorded.
  await harness.database.repository('crmTasks').updateOne({
    filter: { id: 'task-1' },
    values: { subject: 'Local edit' },
  });
  harness.google.listResponses = [
    {
      items: [googleEvent('e1', { etag: 'etag-e1-3', summary: 'Google edit' })],
      nextSyncToken: 'sync-3',
    },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const conflicted = await harness.database
    .repository('googleCalendarEventMappings')
    .findOne({ filter: { id: Number(mapping.id) } });
  expect(conflicted?.conflictState).toBe('pending');
  const kept = await harness.database
    .repository('crmTasks')
    .findOne({ filter: { id: 'task-1' } });
  expect(kept?.subject).toBe('Local edit');

  // A provider-side delete tombstones the event and mapping, never the task.
  harness.google.listResponses = [
    {
      items: [googleEvent('e1', { status: 'cancelled', etag: 'etag-e1-4' })],
      nextSyncToken: 'sync-4',
    },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const afterDelete = await harness.database
    .repository('googleCalendarEventMappings')
    .findOne({ filter: { id: Number(mapping.id) } });
  expect(afterDelete?.conflictState).toBe('providerDeleted');
  expect(
    await harness.database
      .repository('crmTasks')
      .findOne({ filter: { id: 'task-1' } }),
  ).toBeTruthy();
});

test('pushing a task writes once, survives a conflict, and a retried create adopts its event', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  await createTask(harness);

  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-1' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const eventId = await eventIdFor(harness, 'e1');
  const mapping = await harness.service.createMapping('user-1', {
    eventId,
    targetType: 'crmTask',
    targetId: 'task-1',
  });

  harness.google.conflictOnPatch = true;
  await expect(
    harness.service.pushMapping('user-1', String(mapping.id)),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  const conflicted = await harness.database
    .repository('googleCalendarEventMappings')
    .findOne({ filter: { id: Number(mapping.id) } });
  expect(conflicted?.conflictState).toBe('pending');

  harness.google.conflictOnPatch = false;
  const pushed = await harness.service.pushMapping(
    'user-1',
    String(mapping.id),
  );
  expect(pushed.conflictState).toBe('none');
  expect(harness.google.patched.at(-1)?.etag).toBeTruthy();

  // Creating an event with an idempotency key: a retry adopts the existing event.
  const created = await harness.service.createEvent(
    'user-1',
    {
      calendarId: String(calendar.id),
      summary: 'New event',
      start: '2026-12-23T09:00:00.000Z',
      end: '2026-12-23T10:00:00.000Z',
      taskId: 'task-1',
    },
    'stable-key',
  );
  expect(harness.google.inserted).toHaveLength(2);
  harness.google.listResponses = [
    {
      items: [
        harness.google.inserted.find(
          (event) => event.id === created.providerEventId,
        )!,
      ],
    },
  ];
  const retried = await harness.service.createEvent(
    'user-1',
    {
      calendarId: String(calendar.id),
      summary: 'New event',
      start: '2026-12-23T09:00:00.000Z',
      end: '2026-12-23T10:00:00.000Z',
      taskId: 'task-1',
    },
    'stable-key',
  );
  expect(retried.providerEventId).toBe(created.providerEventId);
  expect(harness.google.inserted).toHaveLength(2);

  // Deleting the event in Google keeps the mapped task.
  await harness.service.deleteEvent('user-1', String(created.id));
  expect(harness.google.deleted).toContain(created.providerEventId);
  expect(
    await harness.database
      .repository('crmTasks')
      .findOne({ filter: { id: 'task-1' } }),
  ).toBeTruthy();
});

test('a partial PATCH answer merges into the mirror instead of nulling unchanged fields', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  await createTask(harness);

  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-1' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const eventId = await eventIdFor(harness, 'e1');
  await harness.service.createMapping('user-1', {
    eventId,
    targetType: 'crmTask',
    targetId: 'task-1',
  });

  harness.google.partialPatchResponse = true;
  const updated = await harness.service.updateEvent('user-1', eventId, {
    summary: 'Renamed locally',
  });
  expect(updated.summary).toBe('Renamed locally');
  expect(updated.description).toBe('Description e1');
  expect(updated.location).toBe('Warsaw');
  expect(updated.start).toBe('2026-12-20T08:00:00.000Z');
  expect(updated.end).toBe('2026-12-20T09:00:00.000Z');
  expect(updated.providerEtag).toContain('etag-partial');
});

test('a read-only calendar refuses local creates, updates and deletes', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account, {
    providerCalendarId: 'holidays@example.test',
    accessRole: 'reader',
    defaultWritable: false,
  });
  await createTask(harness);
  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-1' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const eventId = await eventIdFor(harness, 'e1');
  await harness.service.createMapping('user-1', {
    eventId,
    targetType: 'crmTask',
    targetId: 'task-1',
  });

  await expect(
    harness.service.createEvent('user-1', {
      calendarId: String(calendar.id),
      summary: 'Local',
      start: '2026-12-23T09:00:00.000Z',
      end: '2026-12-23T10:00:00.000Z',
    }),
  ).rejects.toMatchObject({ code: 'READ_ONLY_CALENDAR' });
  await expect(
    harness.service.updateEvent('user-1', eventId, { summary: 'Changed' }),
  ).rejects.toMatchObject({ code: 'READ_ONLY_CALENDAR' });
  await expect(
    harness.service.deleteEvent('user-1', eventId),
  ).rejects.toMatchObject({ code: 'READ_ONLY_CALENDAR' });
});

test('a pending conflict can be resolved by taking Google or keeping the local version', async ({
  database,
}) => {
  const harness = createHarness(database);
  const account = await createAccount(harness);
  const calendar = await createCalendar(harness, account);
  await createTask(harness);
  harness.google.listResponses = [
    { items: [googleEvent('e1')], nextSyncToken: 'sync-1' },
  ];
  await harness.service.syncCalendar('user-1', String(calendar.id));
  const eventId = await eventIdFor(harness, 'e1');
  const mapping = await harness.service.createMapping('user-1', {
    eventId,
    targetType: 'crmTask',
    targetId: 'task-1',
  });

  const raiseConflict = async (summary: string): Promise<void> => {
    await harness.database.repository('crmTasks').updateOne({
      filter: { id: 'task-1' },
      values: { subject: 'Local edit' },
    });
    harness.google.listResponses = [
      {
        items: [googleEvent('e1', { etag: `etag-${summary}`, summary })],
        nextSyncToken: `sync-${summary}`,
      },
    ];
    await harness.service.syncCalendar('user-1', String(calendar.id));
  };

  await raiseConflict('Google edit');
  const accepted = await harness.service.resolveMappingConflict(
    'user-1',
    String(mapping.id),
    'acceptProvider',
  );
  expect(accepted.conflictState).toBe('none');
  expect(accepted.conflictPayload).toBeNull();
  expect(
    (
      await harness.database
        .repository('crmTasks')
        .findOne({ filter: { id: 'task-1' } })
    )?.subject,
  ).toBe('Google edit');

  await raiseConflict('Google again');
  const dismissed = await harness.service.resolveMappingConflict(
    'user-1',
    String(mapping.id),
    'dismiss',
  );
  expect(dismissed.conflictState).toBe('none');
  expect(
    (
      await harness.database
        .repository('crmTasks')
        .findOne({ filter: { id: 'task-1' } })
    )?.subject,
  ).toBe('Local edit');

  await expect(
    harness.service.resolveMappingConflict(
      'user-2',
      String(mapping.id),
      'dismiss',
    ),
  ).rejects.toMatchObject({ code: 'MAPPING_NOT_FOUND' });
});
