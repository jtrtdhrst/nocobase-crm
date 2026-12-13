import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Creates the CRM business collections plus the once-per-app lifecycle log
 * tables used by the opportunity pipeline. Self-contained: every field,
 * constraint and index is spelled out here so a later release cannot change
 * what this migration did; schema changes belong in new migrations.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612130001_create_crm',
  async up({ builder }) {
    await builder.createCollection('crmCompanies', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('name', { length: 255 }).notNull();
      c.string('industry', { length: 128 }).nullable();
      c.string('website', { length: 255 }).nullable();
      c.string('phone', { length: 64 }).nullable();
      c.string('email', { length: 255 }).nullable();
      c.string('address', { length: 500 }).nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.index('ownerId', { name: 'ix_crm_companies_owner' });
    });
    await builder.createCollection('crmContacts', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.string('firstName', { length: 128 }).notNull();
      c.string('lastName', { length: 128 }).notNull();
      c.string('email', { length: 255 }).nullable();
      c.string('phone', { length: 64 }).nullable();
      c.string('title', { length: 128 }).nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_contacts_company',
      });
      c.index('companyId', { name: 'ix_crm_contacts_company' });
      c.index('ownerId', { name: 'ix_crm_contacts_owner' });
    });
    await builder.createCollection('crmOpportunities', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.string('contactId', { length: 64 }).nullable();
      c.string('title', { length: 255 }).notNull();
      c.integer('amountCents').nullable();
      c.string('currency', { length: 3 }).notNull().defaultTo('PLN');
      c.string('stage', { length: 32 }).notNull().defaultTo('new');
      c.datetimeTz('statusChangedAt').notNull();
      c.integer('lifecycleVersion').notNull().defaultTo(0);
      c.string('lifecycleDefinition', { length: 128 }).nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_opportunities_company',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_opportunities_contact',
      });
      c.index('companyId', { name: 'ix_crm_opportunities_company' });
      c.index('ownerId', { name: 'ix_crm_opportunities_owner' });
    });
    await builder.createCollection('crmTasks', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('subject', { length: 255 }).notNull();
      c.text('description').nullable();
      c.datetimeTz('dueAt').nullable();
      c.string('status', { length: 32 }).notNull().defaultTo('open');
      c.datetimeTz('statusChangedAt').notNull();
      c.string('ownerId', { length: 64 }).notNull();
      c.string('companyId', { length: 64 }).nullable();
      c.string('opportunityId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_tasks_company',
      });
      c.foreignKey('opportunityId', {
        references: { collection: 'crmOpportunities', fields: ['id'] },
        name: 'fk_crm_tasks_opportunity',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_tasks_contact',
      });
      c.index('opportunityId', { name: 'ix_crm_tasks_opportunity' });
      c.index('ownerId', { name: 'ix_crm_tasks_owner' });
    });
    await builder.createCollection('lifecycleTransitions', (c) => {
      c.bigInt('id').primary().autoIncrement().notNull();
      c.string('lifecycle').notNull();
      c.string('recordId').notNull();
      c.string('transition').notNull();
      c.string('from').nullable();
      c.string('to').notNull();
      c.string('actorId').notNull();
      c.json('input').notNull();
      c.datetimeTz('at').notNull();
      c.integer('version').notNull();
      c.string('requestId').nullable();
      c.string('requestKey').notNull();
      c.unique(['lifecycle', 'recordId', 'version']);
      c.unique(['lifecycle', 'recordId', 'requestKey']);
    });
    await builder.createCollection('lifecycleEffectRuns', (c) => {
      c.bigInt('id').primary().autoIncrement().notNull();
      c.bigInt('transitionId').notNull();
      c.string('lifecycle').notNull();
      c.string('recordId').notNull();
      c.string('effect').notNull();
      c.boolean('stayBound').notNull();
      c.string('status').notNull();
      c.integer('attempts').notNull();
      c.integer('maxAttempts').notNull();
      c.json('result').nullable();
      c.text('error').nullable();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.datetimeTz('claimedAt').nullable();
      c.datetimeTz('runAfter').nullable();
      c.json('continuation').nullable();
      c.datetimeTz('continuationDueAt').nullable();
      c.datetimeTz('continuationAbandonedAt').nullable();
    });
  },
  async down({ builder }) {
    await builder.dropCollection('lifecycleEffectRuns');
    await builder.dropCollection('lifecycleTransitions');
    await builder.dropCollection('crmTasks');
    await builder.dropCollection('crmOpportunities');
    await builder.dropCollection('crmContacts');
    await builder.dropCollection('crmCompanies');
  },
});
export default migration;
