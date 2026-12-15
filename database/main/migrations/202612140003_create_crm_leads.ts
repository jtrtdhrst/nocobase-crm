import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Adds persistent CRM leads and the reverse link from tasks. A converted lead
 * remains a record; its tasks keep leadId so they remain visible there.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612140003_create_crm_leads',
  async up({ builder }) {
    await builder.createCollection('crmLeads', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('title', { length: 255 }).notNull();
      c.string('companyId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.json('labels').notNull();
      c.string('ownerId', { length: 64 }).notNull();
      c.string('convertedOpportunityId', { length: 64 }).nullable();
      c.datetimeTz('convertedAt').nullable();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_leads_company',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_leads_contact',
      });
      c.foreignKey('convertedOpportunityId', {
        references: { collection: 'crmOpportunities', fields: ['id'] },
        name: 'fk_crm_leads_converted_opportunity',
      });
      c.unique('convertedOpportunityId', {
        name: 'uq_crm_leads_converted_opportunity',
      });
      c.index('companyId', { name: 'ix_crm_leads_company' });
      c.index('contactId', { name: 'ix_crm_leads_contact' });
      c.index('ownerId', { name: 'ix_crm_leads_owner' });
    });

    await builder.alterCollection('crmTasks', (c) => {
      c.string('leadId', { length: 64 }).nullable();
      c.foreignKey('leadId', {
        references: { collection: 'crmLeads', fields: ['id'] },
        name: 'fk_crm_tasks_lead',
      });
    });
    await builder.addIndex('crmTasks', {
      fields: ['leadId'],
      name: 'ix_crm_tasks_lead',
    });
  },
  async down({ builder }) {
    await builder.dropIndex('crmTasks', 'ix_crm_tasks_lead');
    await builder.alterCollection('crmTasks', (c) => {
      c.dropConstraint('fk_crm_tasks_lead');
      c.dropField('leadId');
    });
    await builder.dropCollection('crmLeads');
  },
});

export default migration;
