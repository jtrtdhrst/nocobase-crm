import path from 'node:path';
import type { MigrationSource } from '@nocobase/db';
import { describeMigration } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

const sources: readonly MigrationSource[] = [
  {
    packageName: 'crm-test',
    directory: path.resolve(
      import.meta.dirname,
      '../../database/main/migrations',
    ),
  },
];

describeMigration('202612170002_create_company_intelligence', {
  sources,
  up: async ({ expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    for (const field of [
      'legalName',
      'tradingName',
      'businessStatus',
      'businessStartDate',
      'businessEndDate',
      'primaryPkdCode',
      'pkdCodes',
      'activityAddresses',
    ]) {
      expect(Object.keys(companies.fields)).toContain(field);
    }
    await expectCollection('crmCompanySourceSyncs').toExist();
    await expectCollection('crmCompanyFinancialSnapshots').toExist();
    await expectCollection('crmCompanyProcurementEvents').toExist();
    await expectCollection('crmCompanyFinancialSnapshots').toHaveField(
      'revenueMinor',
      { type: 'bigInt', nullable: true },
    );
  },
  down: async ({ expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    expect(companies.fields).not.toHaveProperty('legalName');
    await expectCollection('crmCompanySourceSyncs').not.toExist();
    await expectCollection('crmCompanyFinancialSnapshots').not.toExist();
    await expectCollection('crmCompanyProcurementEvents').not.toExist();
  },
});
