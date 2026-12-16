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

test('Action CRM company commands create, read, edit and delete scoped records', async ({
  app,
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const grants = ['companies', 'contacts', 'opportunities', 'tasks'].map(
    (entity) => ({
      resource: { type: 'composite', id: `crm.${entity}` },
      actions: ['view', 'create', 'edit', 'delete'].map((action) => ({
        action,
        policy: {
          type: 'composite',
          scopes: {
            [entity]: 'allRecords',
            ...(action === 'create' && entity !== 'companies'
              ? { companies: 'allRecords' }
              : {}),
          },
        },
      })),
    }),
  );
  await app.container
    .resolve(authorizationToken)
    .permissionSets.create({ key: 'crm-editor', grants });
  const createUser = await admin.fetch('/users', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({
      name: 'Action CRM editor',
      username: 'actioncrmeditor',
      email: 'action-crm-editor@example.test',
      password: 'Action-test-123!',
      roleScopes: { app: ['member', 'crm-editor'] },
    }),
  });
  expect(createUser.status).toBe(201);
  const editor = await signIn(testApp, {
    username: 'actioncrmeditor',
    password: 'Action-test-123!',
  });
  const create = await editor.fetch('/crmAgent/companies', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({
      name: 'Action integration test company',
      industry: 'Testing',
    }),
  });
  expect(create.status).toBe(200);
  const created = (await create.json()) as {
    data: { id: string };
  };
  expect(created.data.id).toBeTruthy();

  const list = await editor.fetch('/crmAgent/companies');
  expect(list.status).toBe(200);
  expect(
    ((await list.json()) as { data: { id: string }[] }).data.some(
      (company) => company.id === created.data.id,
    ),
  ).toBe(true);

  const update = await editor.fetch(`/crmAgent/companies/${created.data.id}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({ values: { name: 'Action updated company' } }),
  });
  expect(update.status).toBe(200);

  const detail = await editor.fetch(`/crmAgent/companies/${created.data.id}`);
  expect(detail.status).toBe(200);
  // Agent-facing reads are redacted by the AI Data Privacy Guard: the
  // company name is classified REDACT for AI, so the updated raw name must
  // not cross to the agent (the human `/crmCompanies` read still shows it).
  expect(((await detail.json()) as { data: { name: string } }).data.name).toBe(
    '[REDACTED]',
  );

  const entityScenarios = [
    {
      path: 'contacts',
      input: {
        companyId: created.data.id,
        firstName: 'Action',
        lastName: 'Contact',
      },
      values: { title: 'Updated contact' },
    },
    {
      path: 'opportunities',
      input: {
        companyId: created.data.id,
        title: 'Action opportunity',
        amountCents: 50000,
        currency: 'PLN',
      },
      values: { title: 'Updated opportunity' },
    },
    {
      path: 'tasks',
      input: {
        subject: 'Action task',
        description: 'Created through the runner CRM API',
        companyId: created.data.id,
      },
      values: { subject: 'Updated task' },
    },
  ] as const;
  for (const scenario of entityScenarios) {
    const entityCreate = await editor.fetch(`/crmAgent/${scenario.path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'Idempotency-Key': idempotencyKey(),
      },
      body: JSON.stringify(scenario.input),
    });
    expect(entityCreate.status, `${scenario.path} create`).toBe(200);
    const entityRecord = (await entityCreate.json()) as {
      data: { id: string };
    };
    expect(entityRecord.data.id).toBeTruthy();

    const entityUpdate = await editor.fetch(
      `/crmAgent/${scenario.path}/${entityRecord.data.id}`,
      {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'Idempotency-Key': idempotencyKey(),
        },
        body: JSON.stringify({ values: scenario.values }),
      },
    );
    expect(entityUpdate.status, `${scenario.path} edit`).toBe(200);

    const entityDetail = await editor.fetch(
      `/crmAgent/${scenario.path}/${entityRecord.data.id}`,
    );
    expect(entityDetail.status, `${scenario.path} read`).toBe(200);

    const entityDelete = await editor.fetch(
      `/crmAgent/${scenario.path}/${entityRecord.data.id}`,
      {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost',
          'Idempotency-Key': idempotencyKey(),
        },
      },
    );
    expect(entityDelete.status, `${scenario.path} delete`).toBe(200);
  }

  const memberResponse = await admin.fetch('/users', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({
      name: 'CRM member without grants',
      username: 'crmnogrants',
      email: 'crm-no-grants@example.test',
      password: 'Action-test-123!',
      roleScopes: { app: ['member'] },
    }),
  });
  expect(memberResponse.status).toBe(201);
  const member = await signIn(testApp, {
    username: 'crmnogrants',
    password: 'Action-test-123!',
  });
  const deniedCreate = await member.fetch('/crmAgent/companies', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({ name: 'Must not be created' }),
  });
  expect(deniedCreate.status).toBe(403);
  expect((await member.fetch('/crmAgent/companies')).status).toBe(403);
  expect(
    (
      await member.fetch(`/crmAgent/companies/${created.data.id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'Idempotency-Key': idempotencyKey(),
        },
        body: JSON.stringify({ values: { name: 'Must not be changed' } }),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await member.fetch(`/crmAgent/companies/${created.data.id}`, {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost',
          'Idempotency-Key': idempotencyKey(),
        },
      })
    ).status,
  ).toBe(403);

  const remove = await editor.fetch(`/crmAgent/companies/${created.data.id}`, {
    method: 'DELETE',
    headers: {
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
  });
  expect(remove.status).toBe(200);
});
