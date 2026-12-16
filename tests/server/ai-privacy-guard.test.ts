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

const CANARY_NAME = 'Canary Person ZZ';
const CANARY_EMAIL = 'canary.person.zz@example.invalid';
const CANARY_PHONE = '+48 600 700 800';
const CANARY_PESEL = '92051412345';

test('AI agent reads never receive confidential values; humans keep them', async ({
  app,
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const grants = ['companies', 'contacts'].map((entity) => ({
    resource: { type: 'composite', id: `crm.${entity}` },
    actions: ['view', 'create', 'edit', 'delete'].map((action) => ({
      action,
      policy: {
        type: 'composite',
        scopes: {
          [entity]: 'allRecords',
          ...(action === 'create' && entity === 'contacts'
            ? { companies: 'allRecords' }
            : {}),
        },
      },
    })),
  }));
  await app.container
    .resolve(authorizationToken)
    .permissionSets.create({ key: 'privacy-editor', grants });

  const createEditor = await admin.fetch('/users', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({
      name: 'Privacy editor',
      username: 'privacyeditor',
      email: 'privacy-editor@example.test',
      password: 'Action-test-123!',
      roleScopes: { app: ['member', 'privacy-editor'] },
    }),
  });
  expect(createEditor.status).toBe(201);
  const editor = await signIn(testApp, {
    username: 'privacyeditor',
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
      name: CANARY_NAME,
      industry: 'Testing',
      email: CANARY_EMAIL,
      phone: CANARY_PHONE,
    }),
  });
  expect(create.status).toBe(200);
  const created = (await create.json()) as { data: { id: string } };

  // Agent-facing read: no raw canary crosses the boundary.
  const agentDetail = await editor.fetch(
    `/crmAgent/companies/${created.data.id}`,
  );
  expect(agentDetail.status).toBe(200);
  const agentBody = await agentDetail.text();
  expect(agentBody).not.toContain(CANARY_NAME);
  expect(agentBody).not.toContain(CANARY_EMAIL);
  expect(agentBody).not.toContain(CANARY_PHONE);
  expect(agentBody).toContain('[REDACTED]');
  expect(agentBody).toContain('Testing');

  const agentList = await editor.fetch('/crmAgent/companies');
  expect(agentList.status).toBe(200);
  expect(await agentList.text()).not.toContain(CANARY_EMAIL);

  // Human-facing read keeps the original values.
  const humanDetail = await editor.fetch('/crmCompanies/findMany', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
    },
    body: JSON.stringify({}),
  });
  expect(humanDetail.status).toBe(200);
  const humanBody = await humanDetail.text();
  expect(humanBody).toContain(CANARY_EMAIL);

  // Administration API: anonymous denied, plain member denied, admin allowed.
  expect(
    (
      await app.fetch(
        new Request('http://localhost/api/aiPrivacyGuard/policies'),
      )
    ).status,
  ).toBe(401);
  const createMember = await admin.fetch('/users', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': idempotencyKey(),
    },
    body: JSON.stringify({
      name: 'Plain member',
      username: 'plainmember',
      email: 'plain-member@example.test',
      password: 'Action-test-123!',
      roleScopes: { app: ['member'] },
    }),
  });
  expect(createMember.status).toBe(201);
  const member = await signIn(testApp, {
    username: 'plainmember',
    password: 'Action-test-123!',
  });
  expect((await member.fetch('/aiPrivacyGuard/policies')).status).toBe(403);

  const policiesResponse = await admin.fetch('/aiPrivacyGuard/policies');
  expect(policiesResponse.status).toBe(200);
  const policies = (
    (await policiesResponse.json()) as {
      data: { id: number; collection: string; field: string; action: string }[];
    }
  ).data;
  const industryPolicy = policies.find(
    (policy) =>
      policy.collection === 'crmCompanies' && policy.field === 'industry',
  );
  expect(industryPolicy?.action).toBe('ALLOW');

  // Synthetic test: an unclassified PESEL canary never appears in the result.
  const tested = await admin.fetch('/aiPrivacyGuard/testSanitize', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
    },
    body: JSON.stringify({
      collection: 'crmContacts',
      records: [
        {
          id: 'synthetic-1',
          firstName: CANARY_NAME,
          pesel: CANARY_PESEL,
          email: CANARY_EMAIL,
        },
      ],
    }),
  });
  expect(tested.status).toBe(200);
  const testedBody = await tested.text();
  expect(testedBody).not.toContain(CANARY_NAME);
  expect(testedBody).not.toContain(CANARY_PESEL);
  expect(testedBody).not.toContain(CANARY_EMAIL);
  expect(testedBody).toContain('[REDACTED]');

  // A policy change affects subsequent agent reads.
  const updated = await admin.fetch(
    `/aiPrivacyGuard/policies/${industryPolicy!.id}`,
    {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
      body: JSON.stringify({ action: 'REDACT' }),
    },
  );
  expect(updated.status).toBe(200);
  const afterChange = await editor.fetch(
    `/crmAgent/companies/${created.data.id}`,
  );
  expect(afterChange.status).toBe(200);
  const afterBody = await afterChange.text();
  expect(afterBody).not.toContain('Testing');

  // Audit trail records decisions without raw values.
  const auditResponse = await admin.fetch('/aiPrivacyGuard/auditEvents');
  expect(auditResponse.status).toBe(200);
  const auditBody = await auditResponse.text();
  expect(auditBody).toContain('sanitized');
  expect(auditBody).not.toContain(CANARY_EMAIL);
  expect(auditBody).not.toContain(CANARY_PESEL);
}, 120000);
