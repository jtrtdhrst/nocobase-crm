import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMigrator, type MigrationSource } from '@nocobase/db';
import {
  createDatabaseTest,
  describeMigration,
} from '@nocobase/app-testing/server';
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

const EMPTY_CONTACT_COMPANY = 'company-one-empty-contact';
const EMPTY_CONTACT = 'contact-one-empty';
const EXISTING_EMAIL_COMPANY = 'company-one-existing-contact';
const EXISTING_CONTACT = 'contact-one-existing';
const MULTI_CONTACT_COMPANY = 'company-many-contacts';
const MULTI_CONTACT_A = 'contact-many-a';
const MULTI_CONTACT_B = 'contact-many-b';
const NO_CONTACT_COMPANY = 'company-no-contact';
const NO_EMAIL_COMPANY = 'company-no-email';

let upRuns = 0;

describeMigration('202612190001_remove_crm_company_email', {
  sources,
  before: async ({ connection }) => {
    await connection.query
      .insertInto('crmCompanies')
      .values([
        {
          id: EMPTY_CONTACT_COMPANY,
          name: 'One empty contact',
          email: 'one@example.test',
          ownerId: 'user-1',
        },
        {
          id: EXISTING_EMAIL_COMPANY,
          name: 'One contact with email',
          email: 'existing-company@example.test',
          ownerId: 'user-1',
        },
        {
          id: MULTI_CONTACT_COMPANY,
          name: 'Several contacts',
          email: 'many@example.test',
          ownerId: 'user-1',
        },
        {
          id: NO_CONTACT_COMPANY,
          name: 'No contacts',
          email: 'orphan@example.test',
          ownerId: 'user-1',
        },
        {
          id: NO_EMAIL_COMPANY,
          name: 'No company email',
          email: null,
          ownerId: 'user-1',
        },
      ])
      .execute();
    await connection.query
      .insertInto('crmContacts')
      .values([
        {
          id: EMPTY_CONTACT,
          companyId: EMPTY_CONTACT_COMPANY,
          firstName: 'Ada',
          lastName: 'Empty',
          ownerId: 'user-1',
        },
        {
          id: EXISTING_CONTACT,
          companyId: EXISTING_EMAIL_COMPANY,
          firstName: 'Ewa',
          lastName: 'Existing',
          email: 'kept@example.test',
          ownerId: 'user-1',
        },
        {
          id: MULTI_CONTACT_A,
          companyId: MULTI_CONTACT_COMPANY,
          firstName: 'Mia',
          lastName: 'First',
          ownerId: 'user-1',
        },
        {
          id: MULTI_CONTACT_B,
          companyId: MULTI_CONTACT_COMPANY,
          firstName: 'Max',
          lastName: 'Second',
          email: 'max@example.test',
          ownerId: 'user-1',
        },
        {
          id: randomUUID(),
          companyId: NO_EMAIL_COMPANY,
          firstName: 'Nina',
          lastName: 'NoMail',
          ownerId: 'user-1',
        },
      ])
      .execute();
  },
  up: async ({ connection, expectCollection }) => {
    upRuns += 1;
    const companies = await expectCollection('crmCompanies').toExist();
    expect(companies.fields).not.toHaveProperty('email');
    const contacts = await expectCollection('crmContacts').toExist();
    expect(contacts.fields).toHaveProperty('email');
    const reviews = await expectCollection(
      'crmCompanyEmailMigrationReview',
    ).toExist();
    expect(Object.keys(reviews.fields)).toEqual(
      expect.arrayContaining([
        'companyId',
        'companyName',
        'legacyEmail',
        'status',
        'resolutionContactId',
        'resolvedAt',
        'resolvedBy',
      ]),
    );

    const reviewRows = await connection.query
      .selectFrom('crmCompanyEmailMigrationReview')
      .select([
        'companyId',
        'legacyEmail',
        'status',
        'resolutionContactId',
        'decisionNote',
      ])
      .orderBy('companyId')
      .execute();
    // Every legacy address is preserved, and the company without one is not
    // queued.
    expect(reviewRows.map((row) => row.legacyEmail).sort()).toEqual([
      'existing-company@example.test',
      'many@example.test',
      'one@example.test',
      'orphan@example.test',
    ]);
    expect(reviewRows.some((row) => row.companyId === NO_EMAIL_COMPANY)).toBe(
      false,
    );
    for (const companyId of [
      EXISTING_EMAIL_COMPANY,
      MULTI_CONTACT_COMPANY,
      NO_CONTACT_COMPANY,
    ]) {
      expect(
        reviewRows.find((row) => row.companyId === companyId)?.status,
      ).toBe('pending');
    }

    const contactEmails = await connection.query
      .selectFrom('crmContacts')
      .select(['id', 'email'])
      .execute();
    const emailOf = (id: string) =>
      contactEmails.find((row) => row.id === id)?.email ?? null;
    // The single empty contact receives the address, the others stay as they
    // were: an existing email is never overwritten.
    expect(emailOf(EMPTY_CONTACT)).toBe('one@example.test');
    expect(emailOf(EXISTING_CONTACT)).toBe('kept@example.test');
    expect(emailOf(MULTI_CONTACT_A)).toBeNull();
    expect(emailOf(MULTI_CONTACT_B)).toBe('max@example.test');
    if (upRuns === 1) {
      expect(
        reviewRows.find((row) => row.companyId === EMPTY_CONTACT_COMPANY),
      ).toMatchObject({
        status: 'transferred',
        resolutionContactId: EMPTY_CONTACT,
      });
    }
  },
  down: async ({ connection, expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    expect(companies.fields).toHaveProperty('email');
    await expectCollection('crmCompanyEmailMigrationReview').not.toExist();
    const restored = await connection.query
      .selectFrom('crmCompanies')
      .select(['id', 'email'])
      .execute();
    const emailOf = (id: string) =>
      restored.find((row) => row.id === id)?.email ?? null;
    expect(emailOf(EMPTY_CONTACT_COMPANY)).toBe('one@example.test');
    expect(emailOf(EXISTING_EMAIL_COMPANY)).toBe(
      'existing-company@example.test',
    );
    expect(emailOf(MULTI_CONTACT_COMPANY)).toBe('many@example.test');
    expect(emailOf(NO_CONTACT_COMPANY)).toBe('orphan@example.test');
    expect(emailOf(NO_EMAIL_COMPANY)).toBeNull();
    // Rollback never rewrites contact data.
    const contacts = await connection.query
      .selectFrom('crmContacts')
      .select(['id', 'email'])
      .execute();
    expect(contacts.find((row) => row.id === EMPTY_CONTACT)?.email).toBe(
      'one@example.test',
    );
    expect(contacts.find((row) => row.id === EXISTING_CONTACT)?.email).toBe(
      'kept@example.test',
    );
  },
});

const databaseTest = createDatabaseTest({ migrations: sources });

databaseTest(
  'a manual resolution makes the rollback refuse instead of overwriting contact data',
  async ({ connection, database }) => {
    await connection.query
      .insertInto('crmCompanies')
      .values({
        id: 'company-resolved',
        name: 'Resolved company',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmContacts')
      .values({
        id: 'contact-resolved',
        companyId: 'company-resolved',
        firstName: 'Rita',
        lastName: 'Resolved',
        email: 'rita@example.test',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmCompanyEmailMigrationReview')
      .values({
        id: randomUUID(),
        companyId: 'company-resolved',
        companyName: 'Resolved company',
        legacyEmail: 'rita@example.test',
        status: 'assigned',
        resolutionContactId: 'contact-resolved',
        resolvedAt: new Date(),
        resolvedBy: 'user-1',
        createdAt: new Date(),
      })
      .execute();

    // oxlint-disable-next-line vitest/no-standalone-expect -- the custom database fixture is a test block the rule does not recognize
    await expect(
      createMigrator({ database, sources }).rollback(),
    ).rejects.toThrow(/conflict/i);
  },
);
