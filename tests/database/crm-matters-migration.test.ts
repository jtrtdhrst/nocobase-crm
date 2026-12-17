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

describeMigration('202612170001_create_crm_matters', {
  sources,
  up: async ({ expectCollection }) => {
    const matters = await expectCollection('crmMatters').toExist();
    for (const field of [
      'matterNumber',
      'title',
      'description',
      'status',
      'clientCompanyId',
      'clientContactId',
      'leadId',
      'opportunityId',
      'ownerId',
      'openedAt',
      'closedAt',
    ]) {
      expect(Object.keys(matters.fields)).toContain(field);
    }
    await expectCollection('crmMatters').toHaveField('status', {
      nullable: false,
    });
    await expectCollection('crmMatters').toHaveIndex(['matterNumber'], {
      unique: true,
    });
    await expectCollection('crmMatters').toHaveForeignKey(
      ['leadId'],
      'crmLeads',
    );
    await expectCollection('crmMatters').toHaveForeignKey(
      ['opportunityId'],
      'crmOpportunities',
    );
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmMatters').not.toExist();
  },
});
