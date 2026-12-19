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

describeMigration('202612190001_create_crm_projects', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const projects = await expectCollection('crmProjects').toExist();
    expect(Object.keys(projects.fields)).toEqual([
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
    ]);
    expect(projects.primaryKey).toEqual(['id']);

    const tasks = await expectCollection('crmTasks').toExist();
    expect(tasks.fields).toHaveProperty('projectId');

    const companyId = randomUUID();
    const contactId = randomUUID();
    const opportunityId = randomUUID();
    const projectId = randomUUID();
    const taskId = randomUUID();
    const now = new Date();
    await connection.query
      .insertInto('crmCompanies')
      .values({ id: companyId, name: 'Acme', ownerId: 'user-1' })
      .execute();
    await connection.query
      .insertInto('crmContacts')
      .values({
        id: contactId,
        companyId,
        firstName: 'Ada',
        lastName: 'Lovelace',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmOpportunities')
      .values({
        id: opportunityId,
        companyId,
        contactId,
        title: 'First deal',
        currency: 'PLN',
        stage: 'won',
        statusChangedAt: now,
        lifecycleVersion: 4,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmProjects')
      .values({
        id: projectId,
        title: 'First deal delivery',
        sourceOpportunityId: opportunityId,
        companyId,
        contactId,
        ownerId: 'user-1',
        status: 'planned',
        createdAt: now,
        updatedAt: now,
      })
      .execute();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: taskId,
        subject: 'Kickoff',
        status: 'open',
        statusChangedAt: now,
        ownerId: 'user-1',
        projectId,
      })
      .execute();

    // One opportunity opens at most one project.
    await expect(
      connection.query
        .insertInto('crmProjects')
        .values({
          id: randomUUID(),
          title: 'Duplicate delivery',
          sourceOpportunityId: opportunityId,
          ownerId: 'user-1',
          status: 'planned',
          createdAt: now,
          updatedAt: now,
        })
        .execute(),
    ).rejects.toThrow();

    // A task cannot point at a missing project.
    await expect(
      connection.query
        .insertInto('crmTasks')
        .values({
          id: randomUUID(),
          subject: 'Orphan delivery',
          status: 'open',
          statusChangedAt: now,
          ownerId: 'user-1',
          projectId: 'missing-project',
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ connection, expectCollection }) => {
    await expectCollection('crmProjects').not.toExist();
    const tasks = await expectCollection('crmTasks').toExist();
    expect(tasks.fields).not.toHaveProperty('projectId');
    // Existing sales data survives the rollback of the delivery schema.
    const opportunities = await connection.query
      .selectFrom('crmOpportunities')
      .selectAll()
      .execute();
    expect(opportunities.length).toBeGreaterThan(0);
    const remainingTasks = await connection.query
      .selectFrom('crmTasks')
      .selectAll()
      .execute();
    expect(remainingTasks.length).toBeGreaterThan(0);
  },
});
