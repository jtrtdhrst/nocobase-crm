import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Creates legal matters: the unit of work a client relationship, a lead or an
 * opportunity belongs to. A matter is the shared client context every CRM view
 * can point at, so it carries the client link and the lead/opportunity links
 * in one row instead of repeating them on each record.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170001_create_crm_matters',
  async up({ builder }) {
    await builder.createCollection('crmMatters', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('matterNumber', { length: 64 }).notNull();
      c.string('title', { length: 255 }).notNull();
      c.text('description').nullable();
      c.string('status', { length: 32 }).notNull().defaultTo('open');
      c.string('clientCompanyId', { length: 64 }).nullable();
      c.string('clientContactId', { length: 64 }).nullable();
      c.string('leadId', { length: 64 }).nullable();
      c.string('opportunityId', { length: 64 }).nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.datetimeTz('openedAt').notNull();
      c.datetimeTz('closedAt').nullable();
      c.foreignKey('clientCompanyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_matters_client_company',
      });
      c.foreignKey('clientContactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_matters_client_contact',
      });
      c.foreignKey('leadId', {
        references: { collection: 'crmLeads', fields: ['id'] },
        name: 'fk_crm_matters_lead',
      });
      c.foreignKey('opportunityId', {
        references: { collection: 'crmOpportunities', fields: ['id'] },
        name: 'fk_crm_matters_opportunity',
      });
      c.unique('matterNumber', { name: 'uq_crm_matters_number' });
      c.index('clientCompanyId', { name: 'ix_crm_matters_client_company' });
      c.index('clientContactId', { name: 'ix_crm_matters_client_contact' });
      c.index('leadId', { name: 'ix_crm_matters_lead' });
      c.index('opportunityId', { name: 'ix_crm_matters_opportunity' });
      c.index('ownerId', { name: 'ix_crm_matters_owner' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmMatters');
  },
});

export default migration;
