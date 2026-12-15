import { randomUUID } from 'node:crypto';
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

describeMigration('202612140001_add_expected_close_date_to_opportunities', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const opportunities = await expectCollection('crmOpportunities').toExist();
    expect(Object.keys(opportunities.fields)).toContain('expectedCloseDate');
    await expectCollection('crmOpportunities').toHaveField(
      'expectedCloseDate',
      { nullable: true },
    );

    const companyId = randomUUID();
    const opportunityId = randomUUID();
    await connection.query
      .insertInto('crmCompanies')
      .values({
        id: companyId,
        name: 'Close date migration company',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmOpportunities')
      .values({
        id: opportunityId,
        companyId,
        title: 'Expected close date',
        expectedCloseDate: '2030-01-15',
        stage: 'new',
        statusChangedAt: new Date(),
        lifecycleVersion: 0,
        ownerId: 'user-1',
      })
      .execute();
    const storedOpportunity = await connection.query
      .selectFrom('crmOpportunities')
      .select('expectedCloseDate')
      .where('id', '=', opportunityId)
      .executeTakeFirst();
    expect(storedOpportunity?.expectedCloseDate).toBe('2030-01-15');
  },
  down: async ({ expectCollection }) => {
    const opportunities = await expectCollection('crmOpportunities').toExist();
    expect(opportunities.fields).not.toHaveProperty('expectedCloseDate');
  },
});
