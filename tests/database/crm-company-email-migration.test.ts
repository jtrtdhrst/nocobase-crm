import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// @vitest-environment node
import {
  createDatabaseTest,
  type DatabaseTestContext,
} from '@nocobase/app-testing/server';
import { createMigrator, loadMigrations } from '@nocobase/db';
import { expect } from 'vitest';

const migrations = fileURLToPath(
  new URL('../../database/main/migrations', import.meta.url),
);

const MIGRATION = '202612180001_crm_company_email_to_contacts';
const sources = [{ packageName: 'nocobase-crm', directory: migrations }];

const test = createDatabaseTest();

interface Scenario {
  readonly companyId: string;
  readonly contactIds: string[];
}

/** A company that already existed before the identity migration, with its contacts. */
async function insertLegacyCompany(
  connection: DatabaseTestContext['connection'],
  values: {
    readonly name: string;
    readonly email?: string;
    readonly contacts?: readonly { readonly email?: string }[];
  },
): Promise<Scenario> {
  const companyId = randomUUID();
  await connection.query
    .insertInto('crmCompanies')
    .values({
      id: companyId,
      name: values.name,
      email: values.email ?? null,
      ownerId: 'owner-test',
    })
    .execute();
  const contactIds: string[] = [];
  for (const contact of values.contacts ?? []) {
    const contactId = randomUUID();
    contactIds.push(contactId);
    await connection.query
      .insertInto('crmContacts')
      .values({
        id: contactId,
        companyId,
        firstName: 'Jan',
        lastName: 'Kowalski',
        email: contact.email ?? null,
        ownerId: 'owner-test',
      })
      .execute();
  }
  return { companyId, contactIds };
}

test('moves legacy company emails to people and keeps what it cannot decide', async ({
  connection,
  database,
  expectCollection,
}) => {
  const migrator = createMigrator({ database, sources });
  const loaded = await loadMigrations({ sources });
  const position = loaded.findIndex((entry) => entry.name === MIGRATION);
  expect(position).toBeGreaterThan(0);
  await migrator.upTo(loaded[position - 1]!.name);

  const scenarios = {
    singleEmpty: await insertLegacyCompany(connection, {
      name: 'Single empty contact',
      email: 'single@legacy.test',
      contacts: [{}],
    }),
    singleWithEmail: await insertLegacyCompany(connection, {
      name: 'Single contact with email',
      email: 'existing@legacy.test',
      contacts: [{ email: 'person@own.test' }],
    }),
    manyContacts: await insertLegacyCompany(connection, {
      name: 'Several contacts',
      email: 'many@legacy.test',
      contacts: [{}, { email: 'second@own.test' }],
    }),
    noContact: await insertLegacyCompany(connection, {
      name: 'No contact',
      email: 'nobody@legacy.test',
    }),
    noEmail: await insertLegacyCompany(connection, {
      name: 'Company without an email',
      contacts: [{}],
    }),
  };

  const contactEmails = async (
    contactIds: readonly string[],
  ): Promise<(string | null | undefined)[]> => {
    const rows = await connection.query
      .selectFrom('crmContacts')
      .select(['id', 'email'])
      .execute();
    return contactIds.map(
      (id) => rows.find((row) => row.id === id)?.email as string | null,
    );
  };

  await migrator.upTo(MIGRATION);
  await expectCollection('crmCompanies').not.toHaveField('email');
  await expectCollection('crmCompanyEmailMigrationReview').toExist();

  // Exactly one empty contact takes the organization's address; an existing
  // contact address is never overwritten.
  expect(await contactEmails(scenarios.singleEmpty.contactIds)).toEqual([
    'single@legacy.test',
  ]);
  expect(await contactEmails(scenarios.singleWithEmail.contactIds)).toEqual([
    'person@own.test',
  ]);
  expect(await contactEmails(scenarios.noEmail.contactIds)).toEqual([null]);

  const reviews = await connection.query
    .selectFrom('crmCompanyEmailMigrationReview')
    .select([
      'companyId',
      'companyName',
      'legacyEmail',
      'status',
      'resolutionContactId',
    ])
    .execute();
  const reviewOf = (scenario: Scenario) =>
    reviews.find((row) => row.companyId === scenario.companyId);
  expect(reviewOf(scenarios.singleEmpty)).toMatchObject({
    legacyEmail: 'single@legacy.test',
    status: 'migrated',
    resolutionContactId: scenarios.singleEmpty.contactIds[0],
  });
  for (const name of [
    'singleWithEmail',
    'manyContacts',
    'noContact',
  ] as const) {
    expect(reviewOf(scenarios[name])).toMatchObject({
      status: 'pending',
      resolutionContactId: null,
    });
  }
  expect(reviewOf(scenarios.noEmail)).toBeUndefined();

  const rollback = await migrator.rollback();
  expect(rollback.rolledBack).toEqual([MIGRATION]);
  await expectCollection('crmCompanies').toHaveField('email');
  await expectCollection('crmCompanyEmailMigrationReview').not.toExist();

  const companies = await connection.query
    .selectFrom('crmCompanies')
    .select(['id', 'email'])
    .execute();
  const emailOf = (scenario: Scenario) =>
    companies.find((row) => row.id === scenario.companyId)?.email ?? null;
  expect(emailOf(scenarios.singleEmpty)).toBe('single@legacy.test');
  expect(emailOf(scenarios.singleWithEmail)).toBe('existing@legacy.test');
  expect(emailOf(scenarios.manyContacts)).toBe('many@legacy.test');
  expect(emailOf(scenarios.noContact)).toBe('nobody@legacy.test');
  expect(emailOf(scenarios.noEmail)).toBeNull();

  // Contacts are never rewritten by the rollback: the moved address stays on
  // the person, which is the documented duplicate on a rollback.
  expect(await contactEmails(scenarios.singleEmpty.contactIds)).toEqual([
    'single@legacy.test',
  ]);
  expect(await contactEmails(scenarios.singleWithEmail.contactIds)).toEqual([
    'person@own.test',
  ]);
});
