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

describeMigration('202612180001_add_crm_planner', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const tasks = await expectCollection('crmTasks').toExist();
    expect(tasks.fields.priority).toBeDefined();
    expect(tasks.fields.timeEstimateMinutes).toBeDefined();
    expect(tasks.fields.assigneeId).toBeDefined();
    await expectCollection('crmTasks').toHaveIndex(['assigneeId']);

    const blocks = await expectCollection('crmTaskScheduleBlocks').toExist();
    expect(Object.keys(blocks.fields)).toEqual([
      'id',
      'taskId',
      'userId',
      'startAt',
      'endAt',
      'timezone',
      'version',
      'createdAt',
      'updatedAt',
    ]);
    expect(blocks.primaryKey).toEqual(['id']);
    await expectCollection('crmTaskScheduleBlocks').toHaveIndex(['taskId']);
    await expectCollection('crmTaskScheduleBlocks').toHaveIndex(['userId']);
    await expectCollection('crmTaskScheduleBlocks').toHaveIndex(['startAt']);
    await expectCollection('crmTaskScheduleBlocks').toHaveIndex(['endAt']);
    await expectCollection('crmTaskScheduleBlocks').toHaveForeignKey(
      ['taskId'],
      'crmTasks',
    );

    const now = new Date();
    const taskId = randomUUID();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: taskId,
        subject: 'Planner migration task',
        status: 'open',
        statusChangedAt: now,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmTaskScheduleBlocks')
      .values({
        id: randomUUID(),
        taskId,
        userId: 'user-1',
        startAt: now,
        endAt: new Date(now.getTime() + 30 * 60_000),
        timezone: 'Europe/Warsaw',
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .execute();

    await expect(
      connection.query
        .insertInto('crmTaskScheduleBlocks')
        .values({
          id: randomUUID(),
          taskId: 'missing-task',
          userId: 'user-1',
          startAt: now,
          endAt: new Date(now.getTime() + 30 * 60_000),
          timezone: 'Europe/Warsaw',
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmTaskScheduleBlocks').not.toExist();
    await expectCollection('crmTasks').not.toHaveField('priority');
    await expectCollection('crmTasks').not.toHaveField('timeEstimateMinutes');
    await expectCollection('crmTasks').not.toHaveField('assigneeId');
  },
});
