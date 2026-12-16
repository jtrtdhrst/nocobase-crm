import { defineMigration, type MigrationDefinition } from '@nocobase/db';

const migration: MigrationDefinition = defineMigration({
  name: '202612160002_add_crm_lead_source_mail_received_at',
  async up({ builder }) {
    await builder.alterCollection('crmLeads', (c) => {
      c.datetimeTz('sourceMailReceivedAt').nullable();
    });
  },
  async down({ builder }) {
    await builder.alterCollection('crmLeads', (c) => {
      c.dropField('sourceMailReceivedAt');
    });
  },
});

export default migration;
