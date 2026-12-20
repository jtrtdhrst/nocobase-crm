import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Planner: task-level planning properties on `crmTasks` and the separate
 * collection of planned intervals. A schedule block is not a time entry and
 * not a deadline: it only records when someone intends to work on a task.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612180001_add_crm_planner',
  async up({ builder }) {
    await builder.alterCollection('crmTasks', (c) => {
      // urgent | high | normal | low. Validated by the Planner API.
      c.string('priority', { length: 16 }).notNull().defaultTo('normal');
      c.integer('timeEstimateMinutes').nullable();
      c.string('assigneeId', { length: 64 }).nullable();
      c.index('assigneeId', { name: 'ix_crm_tasks_assignee' });
    });

    await builder.createCollection('crmTaskScheduleBlocks', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('taskId', { length: 64 }).notNull();
      // The Planner owner of the interval. Blocks are private to this user.
      c.string('userId', { length: 64 }).notNull();
      // UTC instants; `timezone` is the IANA zone used to place the block.
      c.datetimeTz('startAt').notNull();
      c.datetimeTz('endAt').notNull();
      c.string('timezone', { length: 64 }).notNull();
      c.integer('version').notNull().defaultTo(1);
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.foreignKey('taskId', {
        references: { collection: 'crmTasks', fields: ['id'] },
        name: 'fk_crm_task_schedule_blocks_task',
      });
      c.index('taskId', { name: 'ix_crm_task_schedule_blocks_task' });
      c.index('userId', { name: 'ix_crm_task_schedule_blocks_user' });
      c.index('startAt', { name: 'ix_crm_task_schedule_blocks_start' });
      c.index('endAt', { name: 'ix_crm_task_schedule_blocks_end' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmTaskScheduleBlocks');
    await builder.dropIndex('crmTasks', 'ix_crm_tasks_assignee');
    await builder.alterCollection('crmTasks', (c) => {
      c.dropField('assigneeId');
      c.dropField('timeEstimateMinutes');
      c.dropField('priority');
    });
  },
});

export default migration;
