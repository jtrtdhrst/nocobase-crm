import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Creates the delivery side of the sales funnel: a Project starts only from a
 * won Opportunity, so the source opportunity is unique in the database rather
 * than only blocked in the UI. A company or contact is optional because the
 * client model already allows a standalone person.
 *
 * Self-contained: every field, index and constraint is spelled out here.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612180002_create_crm_projects',
  async up({ builder }) {
    await builder.createCollection('crmProjects', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('title', { length: 255 }).notNull();
      c.text('description').nullable();
      c.string('sourceOpportunityId', { length: 64 }).notNull();
      c.string('companyId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.string('status', { length: 32 }).notNull().defaultTo('planned');
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.unique('sourceOpportunityId', {
        name: 'uq_crm_projects_source_opportunity',
      });
      c.foreignKey('sourceOpportunityId', {
        references: { collection: 'crmOpportunities', fields: ['id'] },
        name: 'fk_crm_projects_source_opportunity',
      });
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_projects_company',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_projects_contact',
      });
      c.index('companyId', { name: 'ix_crm_projects_company' });
      c.index('contactId', { name: 'ix_crm_projects_contact' });
      c.index('ownerId', { name: 'ix_crm_projects_owner' });
      c.index('status', { name: 'ix_crm_projects_status' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmProjects');
  },
});

export default migration;
