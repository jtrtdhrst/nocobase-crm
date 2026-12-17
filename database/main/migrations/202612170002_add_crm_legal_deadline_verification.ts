import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Adds four-eyes verification to the legal deadline register: a critical
 * deadline needs a second person's confirmation before it may be marked
 * verified. The confirmation audit (who, when, outcome and note) is kept on the
 * deadline itself and written only by the deadline's server routes.
 *
 * `confirmedById` holds a user identifier without a database foreign key, like
 * the other CRM person fields, because the users table belongs to the Users
 * plugin.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170002_add_crm_legal_deadline_verification',
  async up({ builder }) {
    await builder.alterCollection('crmLegalDeadlines', (c) => {
      c.boolean('isCritical').notNull().defaultTo(false);
      c.string('confirmedById', { length: 64 }).nullable();
      c.datetimeTz('confirmedAt').nullable();
      c.string('confirmationOutcome', { length: 32 }).nullable();
      c.text('confirmationNote').nullable();
      c.index('confirmedById', {
        name: 'ix_crm_legal_deadlines_confirmer',
      });
    });
  },
  async down({ builder }) {
    await builder.dropIndex(
      'crmLegalDeadlines',
      'ix_crm_legal_deadlines_confirmer',
    );
    await builder.alterCollection('crmLegalDeadlines', (c) => {
      c.dropField('confirmationNote');
      c.dropField('confirmationOutcome');
      c.dropField('confirmedAt');
      c.dropField('confirmedById');
      c.dropField('isCritical');
    });
  },
});

export default migration;
