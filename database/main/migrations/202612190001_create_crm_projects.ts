import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Delivery projects created from a won opportunity, and the task link that
 * keeps delivery work separate from sales work. A project keeps the source
 * opportunity and its client links; `sourceOpportunityId` is unique so one
 * opportunity can never produce a second project, even under concurrent
 * requests.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612190001_create_crm_projects',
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
      c.unique('sourceOpportunityId', {
        name: 'uq_crm_projects_source_opportunity',
      });
      c.index('companyId', { name: 'ix_crm_projects_company' });
      c.index('contactId', { name: 'ix_crm_projects_contact' });
      c.index('ownerId', { name: 'ix_crm_projects_owner' });
      c.index('status', { name: 'ix_crm_projects_status' });
    });

    await builder.alterCollection('crmTasks', (c) => {
      c.string('projectId', { length: 64 }).nullable();
      c.foreignKey('projectId', {
        references: { collection: 'crmProjects', fields: ['id'] },
        name: 'fk_crm_tasks_project',
      });
    });
    await builder.addIndex('crmTasks', {
      fields: ['projectId'],
      name: 'ix_crm_tasks_project',
    });
  },
  async down({ builder }) {
    await builder.dropIndex('crmTasks', 'ix_crm_tasks_project');
    await builder.alterCollection('crmTasks', (c) => {
      c.dropConstraint('fk_crm_tasks_project');
      c.dropField('projectId');
    });
    await builder.dropCollection('crmProjects');
  },
});

export default migration;
