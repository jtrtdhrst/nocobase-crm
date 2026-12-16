import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Adds Polish VAT registry fields and the company VAT lifecycle's persisted
 * state. The generic CRM address stays CRM-owned; both official registry
 * addresses are retained in separate columns.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612150001_add_company_vat_lookup',
  async up({ builder }) {
    await builder.alterCollection('crmCompanies', (c) => {
      c.string('nip', { length: 10 }).nullable();
      c.string('regon', { length: 20 }).nullable();
      c.string('krs', { length: 20 }).nullable();
      c.string('vatStatus', { length: 32 }).nullable();
      c.string('workingAddress', { length: 500 }).nullable();
      c.string('residenceAddress', { length: 500 }).nullable();
      c.json('vatLookupSnapshot').nullable();
      c.json('vatLookupManualFields').nullable();
      c.string('vatLifecycleDefinition', { length: 128 })
        .nullable()
        .defaultTo('crmCompaniesVatLookup');
      c.string('vatLookupStatus', { length: 32 })
        .notNull()
        .defaultTo('notRequested');
      c.datetimeTz('vatLookupStatusChangedAt').nullable();
      c.integer('vatLifecycleVersion').notNull().defaultTo(0);
      c.integer('vatLookupGeneration').notNull().defaultTo(0);
      c.date('vatLookupDate').nullable();
      c.datetimeTz('vatLookupCompletedAt').nullable();
      c.string('vatRequestId', { length: 128 }).nullable();
      c.text('vatLookupError').nullable();
      c.index('nip', { name: 'ix_crm_companies_nip' });
    });
  },
  async down({ builder }) {
    await builder.alterCollection('crmCompanies', (c) => {
      c.dropIndex('ix_crm_companies_nip');
      c.dropField('vatLookupError');
      c.dropField('vatRequestId');
      c.dropField('vatLookupCompletedAt');
      c.dropField('vatLookupDate');
      c.dropField('vatLookupGeneration');
      c.dropField('vatLifecycleVersion');
      c.dropField('vatLookupStatusChangedAt');
      c.dropField('vatLookupStatus');
      c.dropField('vatLifecycleDefinition');
      c.dropField('vatLookupManualFields');
      c.dropField('vatLookupSnapshot');
      c.dropField('residenceAddress');
      c.dropField('workingAddress');
      c.dropField('vatStatus');
      c.dropField('krs');
      c.dropField('regon');
      c.dropField('nip');
    });
  },
});

export default migration;
