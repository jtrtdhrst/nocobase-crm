import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Adds structured company intelligence without copying or replacing the
 * existing VAT/KRS/REGON fields. Raw source responses are deliberately not
 * stored: only normalized facts and source-sync metadata are retained.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170002_create_company_intelligence',
  async up({ builder }) {
    await builder.alterCollection('crmCompanies', (c) => {
      c.string('legalName', { length: 255 }).nullable();
      c.string('tradingName', { length: 255 }).nullable();
      c.string('businessStatus', { length: 32 }).nullable();
      c.date('businessStartDate').nullable();
      c.date('businessEndDate').nullable();
      c.string('primaryPkdCode', { length: 16 }).nullable();
      c.json('pkdCodes').nullable();
      c.json('activityAddresses').nullable();
      c.index('businessStatus', { name: 'ix_crm_companies_business_status' });
      c.index('primaryPkdCode', { name: 'ix_crm_companies_primary_pkd' });
    });

    await builder.createCollection('crmCompanySourceSyncs', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.string('source', { length: 32 }).notNull();
      c.string('externalId', { length: 128 }).nullable();
      c.string('status', { length: 24 }).notNull().defaultTo('never_synced');
      c.datetimeTz('lastAttemptAt').nullable();
      c.datetimeTz('lastSuccessAt').nullable();
      c.datetimeTz('nextSyncAt').nullable();
      c.integer('recordsFetched').notNull().defaultTo(0);
      c.string('checksum', { length: 64 }).nullable();
      c.string('requestId', { length: 128 }).nullable();
      c.string('lastErrorCode', { length: 64 }).nullable();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_company_source_syncs_company',
      });
      c.unique(['companyId', 'source'], {
        name: 'uq_crm_company_source_syncs_company_source',
      });
      c.index('source', { name: 'ix_crm_company_source_syncs_source' });
      c.index('nextSyncAt', { name: 'ix_crm_company_source_syncs_next' });
    });

    await builder.createCollection('crmCompanyFinancialSnapshots', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.integer('financialYear').notNull();
      c.string('statementType', { length: 32 }).nullable();
      c.string('sourceDocumentId', { length: 128 }).nullable();
      c.date('periodStart').nullable();
      c.date('periodEnd').nullable();
      // Amounts are integer minor units (for PLN: grosze), never floats.
      c.bigInt('revenueMinor').nullable();
      c.bigInt('operatingProfitMinor').nullable();
      c.bigInt('netProfitMinor').nullable();
      c.bigInt('totalAssetsMinor').nullable();
      c.bigInt('totalLiabilitiesMinor').nullable();
      c.bigInt('equityMinor').nullable();
      c.bigInt('cashMinor').nullable();
      c.string('currency', { length: 3 }).notNull().defaultTo('PLN');
      c.integer('employeeCount').nullable();
      c.date('filedAt').nullable();
      c.string('sourceDocumentUrl', { length: 1000 }).nullable();
      c.datetimeTz('fetchedAt').notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_company_financial_snapshots_company',
      });
      c.index('companyId', { name: 'ix_crm_company_financial_snapshots_company' });
      c.index('financialYear', { name: 'ix_crm_company_financial_snapshots_year' });
    });

    await builder.createCollection('crmCompanyProcurementEvents', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.string('source', { length: 8 }).notNull();
      c.string('noticeId', { length: 128 }).notNull();
      c.string('companyRole', { length: 24 }).notNull();
      c.string('eventStatus', { length: 32 }).nullable();
      c.string('title', { length: 1000 }).notNull();
      c.string('buyerName', { length: 255 }).nullable();
      c.string('buyerNip', { length: 10 }).nullable();
      c.string('supplierName', { length: 255 }).nullable();
      c.string('supplierNip', { length: 10 }).nullable();
      c.json('cpvCodes').nullable();
      c.bigInt('estimatedValueMinor').nullable();
      c.bigInt('contractValueMinor').nullable();
      c.string('currency', { length: 3 }).nullable();
      c.datetimeTz('publishedAt').nullable();
      c.datetimeTz('submissionDeadline').nullable();
      c.datetimeTz('awardedAt').nullable();
      c.string('noticeUrl', { length: 1000 }).nullable();
      c.datetimeTz('fetchedAt').notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_company_procurement_events_company',
      });
      c.unique(['source', 'noticeId', 'companyId', 'companyRole'], {
        name: 'uq_crm_company_procurement_events_notice_company_role',
      });
      c.index('companyId', { name: 'ix_crm_company_procurement_events_company' });
      c.index('publishedAt', { name: 'ix_crm_company_procurement_events_date' });
      c.index('supplierNip', { name: 'ix_crm_company_procurement_events_supplier_nip' });
    });
  },

  async down({ builder }) {
    await builder.dropCollection('crmCompanyProcurementEvents');
    await builder.dropCollection('crmCompanyFinancialSnapshots');
    await builder.dropCollection('crmCompanySourceSyncs');
    await builder.alterCollection('crmCompanies', (c) => {
      c.dropField('activityAddresses');
      c.dropField('pkdCodes');
      c.dropField('primaryPkdCode');
      c.dropField('businessEndDate');
      c.dropField('businessStartDate');
      c.dropField('businessStatus');
      c.dropField('tradingName');
      c.dropField('legalName');
    });
  },
});

export default migration;
