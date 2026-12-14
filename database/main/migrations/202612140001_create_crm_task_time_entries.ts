import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Stores task time entries independently from task status and description so
 * each entry keeps its original recording user and editable time range.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612140001_create_crm_task_time_entries',
  async up({ builder }) {
    await builder.createCollection('crmTaskTimeEntries', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('taskId', { length: 64 }).notNull();
      c.string('userId', { length: 64 }).notNull();
      c.datetimeTz('startedAt').notNull();
      c.datetimeTz('endedAt').notNull();
      c.integer('durationSeconds').notNull();
      c.text('note').nullable();
      c.json('tags').nullable();
      c.foreignKey('taskId', {
        references: { collection: 'crmTasks', fields: ['id'] },
        name: 'fk_crm_task_time_entries_task',
      });
      c.index('taskId', { name: 'ix_crm_task_time_entries_task' });
      c.index('userId', { name: 'ix_crm_task_time_entries_user' });
      c.index('startedAt', { name: 'ix_crm_task_time_entries_started' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmTaskTimeEntries');
  },
});

export default migration;
