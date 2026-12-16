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

describeMigration('202612150001_add_company_vat_lookup', {
  sources,
  up: async ({ expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    for (const field of [
      'nip',
      'regon',
      'krs',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'vatLookupStatus',
      'vatLookupDate',
      'vatLookupCompletedAt',
      'vatRequestId',
      'vatLookupError',
    ]) {
      expect(Object.keys(companies.fields)).toContain(field);
    }
    await expectCollection('crmCompanies').toHaveField('vatLookupStatus', {
      nullable: false,
    });
  },
  down: async ({ expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    expect(companies.fields).not.toHaveProperty('nip');
    expect(companies.fields).not.toHaveProperty('vatLookupStatus');
  },
});
