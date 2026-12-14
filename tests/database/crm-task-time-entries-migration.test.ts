import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { MigrationSource } from '@nocobase/db';
import { describeMigration } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

const sources: readonly MigrationSource[] = [
  {
    packageName: 'crm-test',
    directory: path.resolve(
      import.meta.dirname,
      '../../database/main/migrations',
    ),
  },
];

describeMigration('202612140001_create_crm_task_time_entries', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const tasks = await expectCollection('crmTasks').toExist();
    expect(tasks.primaryKey).toEqual(['id']);

    const entries = await expectCollection('crmTaskTimeEntries').toExist();
    expect(Object.keys(entries.fields)).toEqual([
      'id',
      'taskId',
      'userId',
      'startedAt',
      'endedAt',
      'durationSeconds',
      'note',
      'tags',
    ]);
    expect(entries.primaryKey).toEqual(['id']);

    const now = new Date();
    const taskId = randomUUID();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: taskId,
        subject: 'Time-entry migration task',
        status: 'open',
        statusChangedAt: now,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmTaskTimeEntries')
      .values({
        id: 'time-entry-1',
        taskId,
        userId: 'user-1',
        startedAt: now,
        endedAt: new Date(now.getTime() + 60_000),
        durationSeconds: 60,
        note: 'Migration check',
        tags: ['test'],
      })
      .execute();

    await expect(
      connection.query
        .insertInto('crmTaskTimeEntries')
        .values({
          id: 'time-entry-orphan',
          taskId: 'missing-task',
          userId: 'user-1',
          startedAt: now,
          endedAt: new Date(now.getTime() + 60_000),
          durationSeconds: 60,
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmTaskTimeEntries').not.toExist();
  },
});
