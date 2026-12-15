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

describeMigration('202612140003_create_crm_leads', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const leads = await expectCollection('crmLeads').toExist();
    expect(Object.keys(leads.fields)).toEqual([
      'id',
      'title',
      'companyId',
      'contactId',
      'labels',
      'ownerId',
      'convertedOpportunityId',
      'convertedAt',
    ]);

    const tasks = await expectCollection('crmTasks').toExist();
    expect(Object.keys(tasks.fields)).toContain('leadId');

    const companyId = randomUUID();
    const contactId = randomUUID();
    const leadId = randomUUID();
    await connection.query
      .insertInto('crmCompanies')
      .values({
        id: companyId,
        name: 'Acme',
        ownerId: 'user-1',
      })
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
      .insertInto('crmLeads')
      .values({
        id: leadId,
        title: 'Interest in analytics',
        companyId,
        contactId,
        labels: ['HOT LEAD', 'WEBSITE LEADS'],
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: randomUUID(),
        subject: 'Follow up',
        status: 'open',
        statusChangedAt: new Date(),
        ownerId: 'user-1',
        leadId,
      })
      .execute();

    await expect(
      connection.query
        .insertInto('crmTasks')
        .values({
          id: randomUUID(),
          subject: 'Follow up',
          status: 'open',
          statusChangedAt: new Date(),
          ownerId: 'user-1',
          leadId: 'missing-lead',
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmLeads').not.toExist();
    const tasks = await expectCollection('crmTasks').toExist();
    expect(tasks.fields).not.toHaveProperty('leadId');
  },
});
