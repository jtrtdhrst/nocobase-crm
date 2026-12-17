import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Creates the legal deadline register and the case/matter register its
 * records point at. Self-contained: every field, constraint and index is
 * spelled out here so a later release cannot change what this migration did.
 *
 * A deadline belongs to exactly one case, and a case's number is unique in the
 * register. `responsibleId` and `ownerId` hold user identifiers without a
 * database foreign key, like every other CRM owner field, because the users
 * table belongs to the Users plugin.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170001_create_crm_legal_deadlines',
  async up({ builder }) {
    await builder.createCollection('crmLegalCases', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('caseNumber', { length: 128 }).notNull();
      c.string('title', { length: 255 }).notNull();
      c.string('status', { length: 32 }).notNull().defaultTo('open');
      c.string('ownerId', { length: 64 }).notNull();
      c.unique('caseNumber', { name: 'uq_crm_legal_cases_number' });
      c.index('ownerId', { name: 'ix_crm_legal_cases_owner' });
    });

    await builder.createCollection('crmLegalDeadlines', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('title', { length: 255 }).notNull();
      c.string('type', { length: 32 }).notNull();
      c.datetimeTz('dueAt').notNull();
      c.string('caseId', { length: 64 }).notNull();
      c.string('source', { length: 500 }).nullable();
      c.text('calculationBasis').nullable();
      c.string('responsibleId', { length: 64 }).notNull();
      c.string('verificationStatus', { length: 32 })
        .notNull()
        .defaultTo('unverified');
      c.string('fulfillmentStatus', { length: 32 })
        .notNull()
        .defaultTo('open');
      c.text('notes').nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.foreignKey('caseId', {
        references: { collection: 'crmLegalCases', fields: ['id'] },
        name: 'fk_crm_legal_deadlines_case',
      });
      c.index('caseId', { name: 'ix_crm_legal_deadlines_case' });
      c.index('responsibleId', {
        name: 'ix_crm_legal_deadlines_responsible',
      });
      c.index('dueAt', { name: 'ix_crm_legal_deadlines_due' });
      c.index('type', { name: 'ix_crm_legal_deadlines_type' });
      c.index('fulfillmentStatus', {
        name: 'ix_crm_legal_deadlines_fulfillment',
      });
      c.index('ownerId', { name: 'ix_crm_legal_deadlines_owner' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmLegalDeadlines');
    await builder.dropCollection('crmLegalCases');
  },
});

export default migration;
