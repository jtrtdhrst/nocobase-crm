import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const idempotencyKey = () => `${Date.now()}.${randomUUID()}`;
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': key,
  },
  body: JSON.stringify(body),
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createCompany(
  session: Session,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const response = await session.fetch(
    '/crmCompanies/create',
    json({ name: `Matter company ${randomUUID().slice(0, 8)}`, ...extra }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { record?: { id?: string }; id?: string };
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

async function createLead(
  session: Session,
  values: Record<string, unknown>,
): Promise<string> {
  const response = await session.fetch(
    '/crmLeads/create',
    json({ labels: [], ...values }),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: { id: string } }).data.id;
}

async function createMatter(
  session: Session,
  values: Record<string, unknown>,
): Promise<string> {
  const response = await session.fetch('/crmMatters/create', json(values));
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: { id: string } }).data.id;
}

async function findRows<T>(
  session: Session,
  repository: string,
  filter: Record<string, unknown> = {},
): Promise<T[]> {
  const response = await session.fetch(
    `/${repository}/findMany`,
    json(Object.keys(filter).length ? { filter } : {}),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: T[] }).data;
}

test('legal matters carry the client context of a lead', async ({
  testApp,
}) => {
  const anonymous = await testApp.request(
    '/crmMatters/create',
    json({ title: 'Anonymous matter' }),
  );
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyId = await createCompany(admin);
  const contactId = await createContact(admin, {
    companyId,
    firstName: 'Ada',
    lastName: 'Nowak',
  });
  const leadId = await createLead(admin, {
    title: `Matter lead ${Date.now()}`,
    companyId,
    contactId,
  });

  // A matter created from the lead keeps the lead's client.
  const firstId = await createMatter(admin, {
    title: 'Contract review',
    leadId,
    clientCompanyId: companyId,
    clientContactId: contactId,
  });
  // A second matter for the same lead is allowed: one lead may need
  // several matters, and the number identifies each one.
  const secondNumber = `M-${Date.now()}`;
  const secondId = await createMatter(admin, {
    title: 'Registration filing',
    matterNumber: secondNumber,
    leadId,
    status: 'pending',
  });
  const duplicate = await admin.fetch(
    '/crmMatters/create',
    json({ title: 'Duplicate number', matterNumber: secondNumber }),
  );
  expect(duplicate.status).toBe(409);

  const matters = await findRows<Record<string, unknown>>(admin, 'crmMatters', {
    leadId,
  });
  expect(matters.map((matter) => matter.id).sort()).toEqual(
    [firstId, secondId].sort(),
  );
  expect(matters.find((matter) => matter.id === firstId)).toMatchObject({
    matterNumber: expect.any(String),
    status: 'open',
    clientCompanyId: companyId,
    clientContactId: contactId,
    openedAt: expect.any(String),
  });

  // Linking an existing matter inherits the lead's client when unset.
  const unlinkedId = await createMatter(admin, { title: 'Unlinked matter' });
  const link = await admin.fetch(
    `/crmLeads/${leadId}/linkMatter`,
    json({ matterId: unlinkedId }),
  );
  expect(link.status).toBe(200);
  const [linked] = await findRows<Record<string, unknown>>(
    admin,
    'crmMatters',
    { id: unlinkedId },
  );
  expect(linked).toMatchObject({
    leadId,
    clientCompanyId: companyId,
    clientContactId: contactId,
  });
  const leadMatters = await admin.fetch(`/crmLeads/${leadId}/matters`, {
    method: 'GET',
    headers: { origin: 'http://localhost' },
  });
  expect(leadMatters.status).toBe(200);
  expect(
    ((await leadMatters.json()) as { data: Array<{ id: string }> }).data,
  ).toHaveLength(3);

  // A matter closes through an ordinary update.
  const close = await admin.fetch(
    '/crmMatters/updateOne',
    json({
      filter: { id: firstId },
      values: { status: 'closed', closedAt: new Date().toISOString() },
    }),
  );
  expect(close.status).toBe(200);
  const [closed] = await findRows<Record<string, unknown>>(
    admin,
    'crmMatters',
    { id: firstId },
  );
  expect(closed).toMatchObject({
    status: 'closed',
    closedAt: expect.any(String),
  });

  // A matter pointing at an invisible record is refused, never stored.
  const foreign = await admin.fetch(
    '/crmMatters/create',
    json({ title: 'Foreign matter', leadId: randomUUID() }),
  );
  expect(foreign.status).toBe(403);
});

test('scoped users cannot use other people\u2019s matters', async ({
  app,
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const own = 'recordsIOwn';
  await app.container.resolve(authorizationToken).permissionSets.create({
    key: 'crm-own-matters',
    grants: [
      {
        resource: { type: 'composite', id: 'crm.companies' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { companies: own } },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.contacts' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { contacts: own } },
          },
          {
            action: 'create',
            policy: { type: 'composite', scopes: { contacts: own } },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.leads' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { leads: own } },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: {
                leads: own,
                companies: own,
                contacts: own,
                clientRelationships: own,
              },
            },
          },
          {
            action: 'linkMatter',
            policy: {
              type: 'composite',
              scopes: { leads: own, matters: own },
            },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.matters' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { matters: own } },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: {
                matters: own,
                companies: own,
                contacts: own,
                leads: own,
                opportunities: own,
              },
            },
          },
          {
            action: 'edit',
            policy: { type: 'composite', scopes: { matters: own } },
          },
        ],
      },
    ],
  });
  const username = `matterowner${Date.now()}`;
  const password = 'Matter-owner-test-123!';
  const user = await admin.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password,
      roleScopes: { app: ['member', 'crm-own-matters'] },
    }),
  );
  expect(user.status).toBe(201);
  const writer = await signIn(testApp, { username, password });

  const ownContact = await createContact(writer, {
    firstName: 'Own',
    lastName: 'Client',
  });
  const ownLead = await createLead(writer, {
    title: 'Own matter lead',
    contactId: ownContact,
  });
  const ownMatter = await createMatter(writer, {
    title: 'Own matter',
    leadId: ownLead,
    clientContactId: ownContact,
  });

  const adminContact = await createContact(admin, {
    firstName: 'Admin',
    lastName: 'Client',
  });
  const adminMatter = await createMatter(admin, { title: 'Admin matter' });
  const adminLead = await createLead(admin, { title: 'Admin matter lead' });

  // Another owner's matter is outside the writer's scope.
  const ownVisible = await findRows<Record<string, unknown>>(
    writer,
    'crmMatters',
    { id: ownMatter },
  );
  expect(ownVisible).toHaveLength(1);
  const foreignLeadMatters = await writer.fetch(
    `/crmLeads/${adminLead}/matters`,
    { method: 'GET', headers: { origin: 'http://localhost' } },
  );
  expect(foreignLeadMatters.status).toBe(403);
  const foreignLink = await writer.fetch(
    `/crmLeads/${ownLead}/linkMatter`,
    json({ matterId: adminMatter }),
  );
  expect(foreignLink.status).toBe(403);
  const foreignClient = await writer.fetch(
    '/crmMatters/create',
    json({ title: 'Foreign client matter', clientContactId: adminContact }),
  );
  expect(foreignClient.status).toBe(403);

  // A role without CRM grants gets nothing, matters included.
  const plainUsername = `plainmatter${Date.now()}`;
  const plainPassword = 'Plain-member-test-123!';
  const plainUser = await admin.fetch(
    '/users',
    json({
      name: plainUsername,
      username: plainUsername,
      email: `${plainUsername}@example.test`,
      password: plainPassword,
      roleScopes: { app: ['member'] },
    }),
  );
  expect(plainUser.status).toBe(201);
  const plain = await signIn(testApp, {
    username: plainUsername,
    password: plainPassword,
  });
  const plainCreate = await plain.fetch(
    '/crmMatters/create',
    json({ title: 'No grant matter' }),
  );
  expect(plainCreate.status).toBe(403);
  const plainMatters = await plain.fetch('/crmMatters/findMany', json({}));
  expect(plainMatters.status).toBe(403);
});
