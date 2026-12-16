import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/** Preserve native Mail identity on leads without copying full mailbox content. */
const migration: MigrationDefinition = defineMigration({
  name: '202612150001_add_crm_lead_mail_sources',
  async up({ builder }) {
    await builder.alterCollection('crmLeads', (c) => {
      c.string('sourceMailAccountId', { length: 64 }).nullable();
      c.string('sourceMailMessageId', { length: 128 }).nullable();
      c.string('sourceMailSender', { length: 255 }).nullable();
      c.unique(['ownerId', 'sourceMailAccountId', 'sourceMailMessageId'], {
        name: 'uq_crm_leads_mail_source',
      });
    });
  },
  async down({ builder }) {
    await builder.alterCollection('crmLeads', (c) => {
      c.dropConstraint('uq_crm_leads_mail_source');
      c.dropField('sourceMailSender');
      c.dropField('sourceMailMessageId');
      c.dropField('sourceMailAccountId');
    });
  },
});

export default migration;
