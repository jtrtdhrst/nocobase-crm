// @vitest-environment node
import { randomUUID } from 'node:crypto';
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
const json = (body: unknown) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': idempotencyKey(),
  },
  body: JSON.stringify(body),
});

function responseId(body: unknown): string {
  const data = (body as { data?: unknown } | null)?.data as
    | { id?: string; record?: { id?: string } }
    | undefined;
  const id = data?.record?.id ?? data?.id;
  if (typeof id !== 'string') throw new Error('The CRM API did not return a record id.');
  return id;
}

test('deletes only an unreferenced opportunity and enforces the delete grant', async ({
  app,
  request,
  testApp,
}) => {
  const path = '/crmOpportunities';
  const anonymous = await request(`${path}/unknown/delete`, json({}));
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyResponse = await admin.fetch('/crmCompanies/create', json({
    name: `Opportunity delete test ${randomUUID().slice(0, 8)}`,
  }));
  expect(companyResponse.status).toBe(200);
  const companyId = responseId(await companyResponse.json());

  const createOpportunity = async (title: string): Promise<string> => {
    const response = await admin.fetch('/crmOpportunities/create', json({
      title,
      companyId,
      currency: 'PLN',
      amountCents: 150000,
    }));
    expect(response.status).toBe(200);
    return responseId(await response.json());
  };

  const linkedId = await createOpportunity('Opportunity with a task dependency');
  const task = await admin.fetch(
    `${path}/${encodeURIComponent(linkedId)}/activities`,
    json({ subject: 'Prepare commercial hand-off' }),
  );
  expect(task.status).toBe(200);

  const blocked = await admin.fetch(
    `${path}/${encodeURIComponent(linkedId)}/delete`,
    json({}),
  );
  expect(blocked.status).not.toBe(200);

  await app.container.resolve(authorizationToken).permissionSets.create({
    key: 'crm-opportunity-view-only',
    grants: [
      {
        resource: { type: 'composite', id: 'crm.opportunities' },
        actions: [
          {
            action: 'view',
            policy: {
              type: 'composite',
              scopes: { opportunities: 'allRecords' },
            },
          },
        ],
      },
    ],
  });
  const username = `crmoppdelete${randomUUID().slice(0, 8)}`;
  const userResponse = await admin.fetch('/users', json({
    name: username,
    username,
    email: `${username}@example.test`,
    password: 'CRM-delete-123!',
    roleScopes: { app: ['member', 'crm-opportunity-view-only'] },
  }));
  expect(userResponse.status).toBe(201);

  const viewer = await signIn(testApp, {
    username,
    password: 'CRM-delete-123!',
  });
  const forbidden = await viewer.fetch(
    `${path}/${encodeURIComponent(linkedId)}/delete`,
    json({}),
  );
  expect(forbidden.status).toBe(403);

  const cleanId = await createOpportunity('Opportunity with no dependencies');
  const deleted = await admin.fetch(
    `${path}/${encodeURIComponent(cleanId)}/delete`,
    json({}),
  );
  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toMatchObject({ data: { deleted: true } });
});
