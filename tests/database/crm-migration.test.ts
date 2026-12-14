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

describeMigration('202612130001_create_crm', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    expect(Object.keys(companies.fields)).toEqual([
      'id',
      'name',
      'industry',
      'website',
      'phone',
      'email',
      'address',
      'ownerId',
    ]);
    expect(companies.primaryKey).toEqual(['id']);
    await expectCollection('crmCompanies').toHaveField('name', {
      nullable: false,
    });

    const contacts = await expectCollection('crmContacts').toExist();
    expect(Object.keys(contacts.fields)).toEqual([
      'id',
      'companyId',
      'firstName',
      'lastName',
      'email',
      'phone',
      'title',
      'ownerId',
    ]);

    const opportunities = await expectCollection('crmOpportunities').toExist();
    expect(Object.keys(opportunities.fields)).toEqual([
      'id',
      'companyId',
      'contactId',
      'title',
      'amountCents',
      'currency',
      'stage',
      'statusChangedAt',
      'lifecycleVersion',
      'lifecycleDefinition',
      'ownerId',
    ]);
    await expectCollection('crmOpportunities').toHaveField('stage', {
      nullable: false,
    });
    const tasks = await expectCollection('crmTasks').toExist();
    expect(Object.keys(tasks.fields)).toEqual([
      'id',
      'subject',
      'description',
      'dueAt',
      'status',
      'statusChangedAt',
      'ownerId',
      'companyId',
      'opportunityId',
      'contactId',
    ]);

    await expectCollection('lifecycleTransitions').toExist();
    await expectCollection('lifecycleEffectRuns').toExist();

    const now = new Date();
    await connection.query
      .insertInto('crmCompanies')
      .values({
        id: 'company-1',
        name: 'Acme',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmContacts')
      .values({
        id: 'contact-1',
        companyId: 'company-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmOpportunities')
      .values({
        id: 'opportunity-1',
        companyId: 'company-1',
        contactId: 'contact-1',
        title: 'First deal',
        currency: 'PLN',
        stage: 'new',
        statusChangedAt: now,
        lifecycleVersion: 0,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmTasks')
      .values({
        id: 'task-1',
        subject: 'Call back',
        status: 'open',
        statusChangedAt: now,
        ownerId: 'user-1',
        opportunityId: 'opportunity-1',
      })
      .execute();

    // The contact must belong to an existing company.
    await expect(
      connection.query
        .insertInto('crmContacts')
        .values({
          id: 'contact-orphan',
          companyId: 'company-missing',
          firstName: 'No',
          lastName: 'Parent',
          ownerId: 'user-1',
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmTasks').not.toExist();
    await expectCollection('crmOpportunities').not.toExist();
    await expectCollection('crmContacts').not.toExist();
    await expectCollection('crmCompanies').not.toExist();
    await expectCollection('lifecycleTransitions').not.toExist();
    await expectCollection('lifecycleEffectRuns').not.toExist();
  },
});
