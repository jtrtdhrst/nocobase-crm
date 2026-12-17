import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Customer 360 keeps every relationship record next to the Client Identity it
 * belongs to. Companies and contacts stay the only customer registry: notes,
 * legal matters and attachments point at them instead of introducing a
 * parallel customer record.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170001_add_customer_360',
  async up({ builder }) {
    await builder.createCollection('crmMatters', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.string('title', { length: 255 }).notNull();
      c.string('reference', { length: 128 }).nullable();
      c.string('status', { length: 32 }).notNull().defaultTo('open');
      c.text('description').nullable();
      c.datetimeTz('openedAt').notNull();
      c.datetimeTz('closedAt').nullable();
      c.string('ownerId', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_matters_company',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_matters_contact',
      });
      c.index('companyId', { name: 'ix_crm_matters_company' });
      c.index('contactId', { name: 'ix_crm_matters_contact' });
      c.index('status', { name: 'ix_crm_matters_status' });
      c.index('openedAt', { name: 'ix_crm_matters_opened' });
    });

    await builder.createCollection('crmNotes', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.string('opportunityId', { length: 64 }).nullable();
      c.string('leadId', { length: 64 }).nullable();
      c.string('matterId', { length: 64 }).nullable();
      // note | decision | arrangement | meeting | email
      c.string('kind', { length: 32 }).notNull().defaultTo('note');
      c.string('title', { length: 255 }).notNull();
      c.text('body').nullable();
      // Email records keep the counterpart and direction; other kinds leave them empty.
      c.string('direction', { length: 16 }).nullable();
      c.string('address', { length: 255 }).nullable();
      c.datetimeTz('occurredAt').notNull();
      c.string('ownerId', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_notes_company',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_notes_contact',
      });
      c.foreignKey('opportunityId', {
        references: { collection: 'crmOpportunities', fields: ['id'] },
        name: 'fk_crm_notes_opportunity',
      });
      c.foreignKey('leadId', {
        references: { collection: 'crmLeads', fields: ['id'] },
        name: 'fk_crm_notes_lead',
      });
      c.foreignKey('matterId', {
        references: { collection: 'crmMatters', fields: ['id'] },
        name: 'fk_crm_notes_matter',
      });
      c.index('companyId', { name: 'ix_crm_notes_company' });
      c.index('contactId', { name: 'ix_crm_notes_contact' });
      c.index('matterId', { name: 'ix_crm_notes_matter' });
      c.index('occurredAt', { name: 'ix_crm_notes_occurred' });
    });

    await builder.createCollection('crmAttachments', (c) => {
      c.uuid('id').primary().notNull();
      c.string('disk', { length: 255 }).notNull();
      c.text('key').notNull();
      c.text('filename').notNull();
      c.string('ext', { length: 32 }).notNull();
      c.string('mimeType', { length: 255 }).notNull();
      c.bigInt('size').notNull();
      c.datetime('createdAt').notNull();
      c.datetime('updatedAt').notNull();
      c.string('companyId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.string('ownerId', { length: 64 }).nullable();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_attachments_company',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_attachments_contact',
      });
      c.index('companyId', { name: 'ix_crm_attachments_company' });
      c.index('contactId', { name: 'ix_crm_attachments_contact' });
    });
  },
  async down({ builder }) {
    await builder.dropCollection('crmAttachments');
    await builder.dropCollection('crmNotes');
    await builder.dropCollection('crmMatters');
  },
});

export default migration;
