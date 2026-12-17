import { randomUUID } from 'node:crypto';
import path from 'node:path';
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

describeMigration('202612170003_add_crm_task_activity_type', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const tasks = await expectCollection('crmTasks').toExist();
    expect(Object.keys(tasks.fields)).toContain('activityType');
    await expectCollection('crmTasks').toHaveField('activityType', {
      nullable: false,
    });

    const now = new Date();
    const defaultTaskId = randomUUID();
    const callTaskId = randomUUID();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: defaultTaskId,
        subject: 'Existing task remains a task',
        status: 'open',
        statusChangedAt: now,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: callTaskId,
        subject: 'Call activity',
        activityType: 'call',
        status: 'open',
        statusChangedAt: now,
        ownerId: 'user-1',
      })
      .execute();

    const records = await connection.query
      .selectFrom('crmTasks')
      .select(['id', 'activityType'])
      .where('id', 'in', [defaultTaskId, callTaskId])
      .execute();
    expect(records).toEqual(
      expect.arrayContaining([
        { id: defaultTaskId, activityType: 'task' },
        { id: callTaskId, activityType: 'call' },
      ]),
    );
  },
  down: async ({ expectCollection }) => {
    const tasks = await expectCollection('crmTasks').toExist();
    expect(tasks.fields).not.toHaveProperty('activityType');
  },
});
