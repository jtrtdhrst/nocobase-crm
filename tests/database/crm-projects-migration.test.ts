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

const COMPANY_ID = 'project-company';
const OPPORTUNITY_ID = 'project-opportunity';

describeMigration('202612190002_create_crm_projects', {
  sources,
  before: async ({ connection }) => {
    await connection.query
      .insertInto('crmCompanies')
      .values({ id: COMPANY_ID, name: 'Project company', ownerId: 'user-1' })
      .execute();
    await connection.query
      .insertInto('crmOpportunities')
      .values({
        id: OPPORTUNITY_ID,
        companyId: COMPANY_ID,
        title: 'Won deal',
        currency: 'PLN',
        stage: 'won',
        statusChangedAt: new Date(),
        lifecycleVersion: 1,
        ownerId: 'user-1',
      })
      .execute();
  },
  up: async ({ connection, expectCollection }) => {
    const projects = await expectCollection('crmProjects').toExist();
    expect(Object.keys(projects.fields)).toEqual(
      expect.arrayContaining([
        'id',
        'title',
        'description',
        'sourceOpportunityId',
        'companyId',
        'contactId',
        'ownerId',
        'status',
        'createdAt',
        'updatedAt',
      ]),
    );
    await expectCollection('crmProjects').toHaveIndex(
      ['sourceOpportunityId'],
      { unique: true },
    );
    await expectCollection('crmProjects').toHaveForeignKey(
      ['sourceOpportunityId'],
      'crmOpportunities',
    );
    const now = new Date();
    await connection.query
      .insertInto('crmProjects')
      .values({
        id: randomUUID(),
        title: 'Won deal',
        sourceOpportunityId: OPPORTUNITY_ID,
        companyId: COMPANY_ID,
        ownerId: 'user-1',
        status: 'planned',
        createdAt: now,
        updatedAt: now,
      })
      .execute();
    // One opportunity never produces two projects.
    await expect(
      connection.query
        .insertInto('crmProjects')
        .values({
          id: randomUUID(),
          title: 'Duplicate',
          sourceOpportunityId: OPPORTUNITY_ID,
          ownerId: 'user-1',
          status: 'planned',
          createdAt: now,
          updatedAt: now,
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmProjects').not.toExist();
  },
});
