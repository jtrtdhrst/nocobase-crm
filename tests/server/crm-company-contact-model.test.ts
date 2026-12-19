import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { expect } from 'vitest';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const idempotencyKey = () => `${Date.now()}.${randomUUID()}`;
const headers = (key = idempotencyKey()) => ({
  'content-type': 'application/json',
  origin: 'http://localhost',
  'Idempotency-Key': key,
});
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: headers(key),
  body: JSON.stringify(body),
});
const patch = (body: unknown, key = idempotencyKey()) => ({
  method: 'PATCH',
  headers: headers(key),
  body: JSON.stringify(body),
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createCompany(
  session: Session,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const response = await session.fetch(
    '/crmCompanies/create',
    json({
      name: `Company ${Date.now()} ${randomUUID().slice(0, 8)}`,
      ...extra,
    }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createContact(
  session: Session,
  values: Record<string, unknown>,
): Promise<string> {
  const response = await session.fetch('/crmContacts/create', json(values));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function findRows<T>(
  session: Session,
  repository: string,
  filter: Record<string, unknown> = {},
): Promise<T[]> {
  const response = await session.fetch(
    `/${repository}/findMany`,
    json({ filter }),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: T[] }).data;
}

test('an organization has no e-mail; the address lives on its people', async ({
  testApp,
}) => {
  const anonymous = await testApp.request(
    '/crmCompanies/create',
    json({ name: 'Anonymous company', email: 'anon@example.test' }),
  );
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  // The company contract has no e-mail at all: a client that still sends one
  // gets a validation error instead of a silently ignored field.
  const rejectedCreate = await admin.fetch(
    '/crmCompanies/create',
    json({ name: 'Company with email', email: 'office@example.test' }),
  );
  expect(rejectedCreate.status).toBe(400);

  const companyId = await createCompany(admin, { phone: '+48 22 555 01 00' });
  const rejectedUpdate = await admin.fetch(
    `/crmCompanies/${companyId}`,
    patch({ values: { email: 'changed@example.test' } }),
  );
  expect(rejectedUpdate.status).toBe(400);

  const [company] = await findRows<Record<string, unknown>>(
    admin,
    'crmCompanies',
    { id: companyId },
  );
  expect(company).not.toHaveProperty('email');

  // A contact keeps its own address, and editing it changes only that person.
  const firstContactId = await createContact(admin, {
    companyId,
    firstName: 'Jan',
    lastName: 'Kowalski',
    email: 'jan@example.test',
    title: 'Director',
  });
  const secondContactId = await createContact(admin, {
    companyId,
    firstName: 'Anna',
    lastName: 'Nowak',
    email: 'anna@example.test',
  });
  const updateContact = await admin.fetch(
    '/crmContacts/updateOne',
    json({
      filter: { id: firstContactId },
      values: { email: 'jan.nowy@example.test' },
    }),
  );
  expect(updateContact.status).toBe(200);

  const contacts = await findRows<Record<string, unknown>>(
    admin,
    'crmContacts',
    { companyId },
  );
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  expect(byId.get(firstContactId)?.email).toBe('jan.nowy@example.test');
  expect(byId.get(secondContactId)?.email).toBe('anna@example.test');

  // Customer 360 lists the people of the organization.
  const profile = await admin.fetch(`/crmCustomers/company/${companyId}/360`);
  expect(profile.status).toBe(200);
  const profileBody = (await profile.json()) as {
    data: {
      customer: {
        company: Record<string, unknown>;
        contacts: Array<Record<string, unknown>>;
      };
    };
  };
  expect(profileBody.data.customer.company).not.toHaveProperty('email');
  expect(
    profileBody.data.customer.contacts.map((contact) => contact.id).sort(),
  ).toEqual([firstContactId, secondContactId].sort());
}, 120_000);

test('legacy company addresses are resolved by an explicit decision', async ({
  testApp,
  connection,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyId = await createCompany(admin);
  const otherCompanyId = await createCompany(admin);
  const emptyContactId = await createContact(admin, {
    companyId,
    firstName: 'Empty',
    lastName: 'Contact',
  });
  const takenContactId = await createContact(admin, {
    companyId,
    firstName: 'Taken',
    lastName: 'Contact',
    email: 'taken@example.test',
  });
  const otherContactId = await createContact(admin, {
    companyId: otherCompanyId,
    firstName: 'Other',
    lastName: 'Contact',
  });

  const now = new Date();
  const seedReview = async (
    reviewCompanyId: string,
    legacyEmail: string,
  ): Promise<string> => {
    const id = randomUUID();
    await connection.repository('crmCompanyEmailMigrationReview').createOne({
      values: {
        id,
        companyId: reviewCompanyId,
        companyName: 'Legacy company',
        legacyEmail,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
    });
    return id;
  };
  const movableReviewId = await seedReview(companyId, 'legacy@example.test');
  const takenReviewId = await seedReview(companyId, 'second@example.test');
  const wrongCompanyReviewId = await seedReview(
    otherCompanyId,
    'other@example.test',
  );

  // The review queue is not an ordinary CRM endpoint.
  const ordinaryRequest = await admin.fetch(
    '/crmCompanyEmailMigrationReview/findMany',
    json({}),
  );
  expect(ordinaryRequest.status).toBe(404);

  const list = await admin.fetch('/crmCompanyEmailReviews');
  expect(list.status).toBe(200);
  expect(
    ((await list.json()) as { data: Array<{ id: string }> }).data.map(
      (row) => row.id,
    ),
  ).toEqual(
    expect.arrayContaining([
      movableReviewId,
      takenReviewId,
      wrongCompanyReviewId,
    ]),
  );

  // A contact of another company cannot receive this company's address.
  const wrongCompany = await admin.fetch(
    `/crmCompanyEmailReviews/${wrongCompanyReviewId}/resolve`,
    json({ contactId: emptyContactId }),
  );
  expect(wrongCompany.status).toBe(403);

  // An address is never written over a different one.
  const taken = await admin.fetch(
    `/crmCompanyEmailReviews/${takenReviewId}/resolve`,
    json({ contactId: takenContactId }),
  );
  expect(taken.status).toBe(409);

  const resolved = await admin.fetch(
    `/crmCompanyEmailReviews/${movableReviewId}/resolve`,
    json({ contactId: emptyContactId }),
  );
  expect(resolved.status).toBe(200);
  const resolvedBody = (await resolved.json()) as {
    data: { status: string; resolutionContactId: string };
  };
  expect(resolvedBody.data).toMatchObject({
    status: 'resolved',
    resolutionContactId: emptyContactId,
  });
  const contacts = await findRows<Record<string, unknown>>(
    admin,
    'crmContacts',
    { id: emptyContactId },
  );
  expect(contacts[0]?.email).toBe('legacy@example.test');

  // A second decision on the same row is refused.
  const again = await admin.fetch(
    `/crmCompanyEmailReviews/${movableReviewId}/resolve`,
    json({ contactId: emptyContactId }),
  );
  expect(again.status).toBe(400);

  const obsolete = await admin.fetch(
    `/crmCompanyEmailReviews/${takenReviewId}/obsolete`,
    json({}),
  );
  expect(obsolete.status).toBe(200);
  const obsoleteBody = (await obsolete.json()) as {
    data: { status: string };
  };
  expect(obsoleteBody.data.status).toBe('obsolete');

  // A member without the review grants cannot decide anything.
  const username = `emailreview${Date.now()}`;
  const userResponse = await admin.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Email-review-test-123!',
      roleScopes: { app: ['member'] },
    }),
  );
  expect(userResponse.status).toBe(201);
  const member = await signIn(testApp, {
    username,
    password: 'Email-review-test-123!',
  });
  expect((await member.fetch('/crmCompanyEmailReviews')).status).toBe(403);
  expect(
    (
      await member.fetch(
        `/crmCompanyEmailReviews/${wrongCompanyReviewId}/resolve`,
        json({ contactId: otherContactId }),
      )
    ).status,
  ).toBe(403);
}, 120_000);
