import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Classifies CRM activities without changing their existing workflow status.
 * Existing tasks are migrated to the generic task type and retain their IDs,
 * links, descriptions and due dates.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170003_add_crm_task_activity_type',
  async up({ builder }) {
    await builder.alterCollection('crmTasks', (c) => {
      c.string('activityType', { length: 32 }).notNull().defaultTo('task');
    });
  },
  async down({ builder }) {
    await builder.alterCollection('crmTasks', (c) => {
      c.dropField('activityType');
    });
  },
});

export default migration;
