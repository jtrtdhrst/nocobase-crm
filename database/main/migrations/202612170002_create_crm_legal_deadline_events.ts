import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Records every fulfillment or verification status change of a legal
 * deadline, so the register keeps an audit trail instead of only the latest
 * value. Self-contained: the table, its constraint and its indexes are all
 * declared here, and `down` drops exactly this table.
 *
 * An event names the changed field, the previous and the new value, who made
 * the change and when. `changedById` holds a user identifier without a
 * database foreign key, like every other CRM owner field, because the users
 * table belongs to the Users plugin.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170002_create_crm_legal_deadline_events',
  async up({ builder }) {
    await builder.createCollection('crmLegalDeadlineEvents', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('deadlineId', { length: 64 }).notNull();
      c.string('field', { length: 32 }).notNull();
      c.string('fromValue', { length: 32 }).nullable();
      c.string('toValue', { length: 32 }).notNull();
      c.string('changedById', { length: 64 }).notNull();
      c.datetimeTz('changedAt').notNull();
      c.foreignKey('deadlineId', {
        references: { collection: 'crmLegalDeadlines', fields: ['id'] },
        name: 'fk_crm_legal_deadline_events_deadline',
        // History belongs to its deadline: deleting the deadline deletes it.
        onDelete: 'cascade',
      });
      c.index('deadlineId', {
        name: 'ix_crm_legal_deadline_events_deadline',
      });
      c.index('changedAt', { name: 'ix_crm_legal_deadline_events_changed' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmLegalDeadlineEvents');
  },
});

export default migration;
