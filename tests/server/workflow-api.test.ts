import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect, vi } from 'vitest';
import { createAppTest, type TestApp } from '@nocobase/app-testing/server';
import type { Application } from '@nocobase/app-server/application';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { createStandaloneServer } from '../../server/standalone.js';

// Ministry responses are mocked; no test reaches the real VAT registry.
type RegistryHandler = (nip: string) => Response | Promise<Response>;
let handler: RegistryHandler = () =>
  Response.json({ result: { subject: null } });

const foundResponse = (nip: string) =>
  Response.json({
    result: {
      requestId: `req-${nip}`,
      subject: {
        nip,
        name: `Registry ${nip}`,
        regon: '1234567890',
        krs: '5260001245',
        statusVat: 'VAT REG',
        workingAddress: `Working ${nip}`,
        residenceAddress: `Residence ${nip}`,
      },
    },
  });

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (!url.includes('/api/search/nip/')) return new Response('{}', { status: 200 });
  const nip = decodeURIComponent(
    url.split('/api/search/nip/')[1]?.split('?')[0] ?? '',
  );
  return handler(nip);
});
globalThis.fetch = fetchMock as unknown as typeof fetch;

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const key = () => `${Date.now()}.${randomUUID()}`;
const get = () => ({ method: 'GET', headers: { origin: 'http://localhost' } });
const json = (body: unknown, method = 'POST') => ({
  method,
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    ...(method === 'POST' ? { 'Idempotency-Key': key() } : {}),
  },
  body: JSON.stringify(body ?? null),
});

const NIP = '0100008225';
const NIP_FAILING = '0100009590';

type Session = Awaited<ReturnType<typeof signIn>>;

async function createUser(
  admin: Session,
  username: string,
  roleScopes: Record<string, string[]>,
) {
  const response = await admin.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Workflow-test-123!',
      roleScopes,
    }),
  );
  expect(response.status).toBe(201);
}

async function createReader(
  admin: Session,
  testApp: TestApp,
  app: Application,
  username: string,
  extraRoles: string[] = [],
) {
  const readRole = `${username}-read`;
  await app.container
    .resolve(authorizationToken)
    .permissionSets.create({
      key: readRole,
      grants: [
        {
          resource: { type: 'settings', id: 'workflow-management' },
          actions: [{ action: 'read' }],
        },
      ],
    });
  await createUser(admin, username, {
    app: ['member', readRole, ...extraRoles],
  });
  return signIn(testApp, {
    username,
    password: 'Workflow-test-123!',
  });
}

async function createCompany(
  admin: Session,
  values: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await admin.fetch('/crmCompanies/create', json(values));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: Record<string, unknown> & { record?: Record<string, unknown> };
  };
  return body.data.record ?? body.data;
}

async function waitFor(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs = 20_000,
) {
  const start = Date.now();
  let last: unknown;
  while (Date.now() - start < timeoutMs) {
    last = await predicate();
    if (last === true) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`condition not met: ${String(last)}`);
}

test('workflow endpoints require authentication', async ({ testApp }) => {
  expect((await testApp.request('/workflows/definitions')).status).toBe(401);
  expect((await testApp.request('/workflows/executions')).status).toBe(401);
  expect(
    (
      await testApp.request(
        '/workflows/executions/crmOpportunities/unknown/effectRuns/run-1/retry',
        json({ force: true }),
      )
    ).status,
  ).toBe(401);
});

test('an administrator lists definitions with versions and reads one', async ({
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const list = await admin.fetch('/workflows/definitions', get());
  expect(list.status).toBe(200);
  const body = (await list.json()) as {
    data: Array<{
      key: string;
      versions: Array<{ name: string; version: number }>;
      description: unknown;
    }>;
  };
  expect(body.data.map((row) => row.key).sort()).toEqual([
    'crmCompaniesVatLookup',
    'crmOpportunities',
  ]);
  for (const row of body.data) {
    expect(row.versions.length).toBeGreaterThan(0);
    expect(row.description).toBeTruthy();
  }

  const definition = await admin.fetch(
    '/workflows/definitions/crmOpportunities',
    get(),
  );
  expect(definition.status).toBe(200);
  const definitionBody = (await definition.json()) as {
    data: { key: string; versions: Array<{ version: number }>; description: unknown };
  };
  expect(definitionBody.data.key).toBe('crmOpportunities');
  expect(definitionBody.data.description).toBeTruthy();

  expect(
    (await admin.fetch('/workflows/definitions/unknown', get())).status,
  ).toBe(404);
  expect(
    (await admin.fetch('/workflows/definitions/crmOpportunities?version=999', get()))
      .status,
  ).toBe(404);
});

test('reading needs the workflow read grant while retry needs the admin grant', async ({
  testApp,
  app,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const reader = await createReader(admin, testApp, app, 'workflowreader');

  expect((await reader.fetch('/workflows/definitions', get())).status).toBe(200);
  expect((await reader.fetch('/workflows/executions', get())).status).toBe(200);
  // Without a CRM company view grant the reader sees no execution rows.
  const executions = (await (
    await reader.fetch('/workflows/executions', get())
  ).json()) as { data: unknown[] };
  expect(executions.data).toEqual([]);

  const denied = await reader.fetch(
    '/workflows/executions/crmCompaniesVatLookup/unknown/effectRuns/run-1/retry',
    json({ force: true }),
  );
  expect(denied.status).toBe(403);

  await createUser(admin, 'plainmember', { app: ['member'] });
  const plain = await signIn(testApp, {
    username: 'plainmember',
    password: 'Workflow-test-123!',
  });
  expect((await plain.fetch('/workflows/definitions', get())).status).toBe(403);
});

test('executions and details show persisted transitions to allowed readers only', async ({
  testApp,
  app,
}) => {
  handler = (nip) => foundResponse(nip);
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const company = await createCompany(admin, { name: 'Workflow Co', nip: NIP });
  const id = String(company.id);
  await waitFor(async () => {
    const response = await admin.fetch('/crmCompanies/findMany', json({}));
    const body = (await response.json()) as { data: Array<Record<string, unknown>> };
    return body.data.find((row) => row.id === id)?.vatLookupStatus === 'enriched';
  });

  const executions = (await (
    await admin.fetch('/workflows/executions', get())
  ).json()) as {
    data: Array<Record<string, unknown>>;
  };
  const row = executions.data.find((item) => item.recordId === id);
  expect(row).toMatchObject({
    lifecycle: 'crmCompaniesVatLookup',
    recordId: id,
    state: 'enriched',
  });
  expect(String(row?.recordLabel)).toContain('Workflow Co');

  const detail = await admin.fetch(
    `/workflows/executions/crmCompaniesVatLookup/${id}`,
    get(),
  );
  expect(detail.status).toBe(200);
  const detailBody = (await detail.json()) as {
    data: {
      state: string;
      transitions: Array<{ transition: string }>;
      effects: Array<{ effect: string; status: string }>;
    };
  };
  expect(detailBody.data.state).toBe('enriched');
  expect(detailBody.data.transitions.map((entry) => entry.transition)).toEqual(
    expect.arrayContaining(['requestLookup', 'startLookup', 'completeLookup']),
  );
  expect(detailBody.data.effects.length).toBeGreaterThan(0);

  // A reader who may read workflows but not this company sees no execution.
  const reader = await createReader(admin, testApp, app, 'executionreader');
  const hidden = (await (
    await reader.fetch('/workflows/executions', get())
  ).json()) as { data: unknown[] };
  expect(hidden.data).toEqual([]);
  expect(
    (await reader.fetch(`/workflows/executions/crmCompaniesVatLookup/${id}`, get()))
      .status,
  ).toBe(403);

  // Granting the company view opens the same execution to that reader.
  await app.container
    .resolve(authorizationToken)
    .permissionSets.create({
      key: 'crm-company-viewer',
      grants: [
        {
          resource: { type: 'composite', id: 'crm.companies' },
          actions: [
            {
              action: 'view',
              policy: {
                type: 'composite',
                scopes: { companies: 'allRecords' },
              },
            },
          ],
        },
      ],
    });
  const viewer = await createReader(
    admin,
    testApp,
    app,
    'companyviewer',
    ['crm-company-viewer'],
  );
  const visible = (await (
    await viewer.fetch('/workflows/executions', get())
  ).json()) as { data: Array<Record<string, unknown>> };
  expect(visible.data.some((item) => item.recordId === id)).toBe(true);
  expect(
    (await viewer.fetch(`/workflows/executions/crmCompaniesVatLookup/${id}`, get()))
      .status,
  ).toBe(200);
});

test('an administrator can retry a failed effect while a reader cannot', async ({
  testApp,
  app,
}) => {
  handler = () => new Response('server error', { status: 400 });
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const company = await createCompany(admin, {
    name: 'Failing Co',
    nip: NIP_FAILING,
  });
  const id = String(company.id);
  const detail = async () =>
    (await (
      await admin.fetch(`/workflows/executions/crmCompaniesVatLookup/${id}`, get())
    ).json()) as {
      data: {
        state: string;
        effects: Array<{ id: string; status: string; attempts: number }>;
      };
    };
  await waitFor(async () => (await detail()).data.state === 'failed');
  const failedRun = (await detail()).data.effects.find(
    (effect) => effect.status === 'failed',
  );
  expect(failedRun).toBeTruthy();

  const reader = await createReader(admin, testApp, app, 'retryreader');
  const denied = await reader.fetch(
    `/workflows/executions/crmCompaniesVatLookup/${id}/effectRuns/${failedRun?.id}/retry`,
    json({ force: true, reason: 'test retry' }),
  );
  expect(denied.status).toBe(403);

  handler = (nip) => foundResponse(nip);
  const retried = await admin.fetch(
    `/workflows/executions/crmCompaniesVatLookup/${id}/effectRuns/${failedRun?.id}/retry`,
    json({ force: true, reason: 'registry is back' }),
  );
  expect(retried.status).toBe(200);
  // The retried effect is attempted again; its continuation cannot move the
  // record because the lookup already settled it in the failed state.
  await waitFor(async () => {
    const current = await detail();
    const run = current.data.effects.find(
      (effect) => effect.id === failedRun?.id,
    );
    return Boolean(run && run.attempts > (failedRun?.attempts ?? 0));
  });
});
