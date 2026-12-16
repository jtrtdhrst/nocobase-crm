import { defineMigration, type MigrationDefinition } from '@nocobase/db';

const migration: MigrationDefinition = defineMigration({
  name: '202612160001_add_crm_lead_rejected_at',
  async up({ builder }) {
    await builder.alterCollection('crmLeads', (c) => {
      c.datetimeTz('rejectedAt').nullable();
    });
  },
  async down({ builder }) {
    await builder.alterCollection('crmLeads', (c) => {
      c.dropField('rejectedAt');
    });
  },
});

export default migration;
