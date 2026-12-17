import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import {
  databaseManagerToken,
  isUniqueConstraintViolation,
} from '@nocobase/db';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const password = 'Company-intel-123!';

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    ...(method === 'POST' || method === 'PATCH'
      ? { 'Idempotency-Key': `${Date.now()}.${randomUUID()}` }
      : {}),
  },
  body: JSON.stringify(body),
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createCompany(session: Session, name: string): Promise<string> {
  const response = await session.fetch('/crmCompanies/create', json({ name }));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createUser(
  session: Session,
  username: string,
  roleScopes: Record<string, string[]>,
): Promise<void> {
  const response = await session.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password,
      roleScopes,
    }),
  );
  expect(response.status).toBe(201);
}

test('registry profile fields round-trip through company create and update', async ({
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const dateOnly = (value: unknown) => String(value ?? '').slice(0, 10);

  const created = await admin.fetch(
    '/crmCompanies/create',
    json({
      name: 'Roundtrip Registry sp. z o.o.',
      legalName: 'Roundtrip Registry spółka z ograniczoną odpowiedzialnością',
      tradingName: 'Roundtrip',
      businessStatus: 'active',
      businessStartDate: '2020-01-02',
      businessEndDate: '2024-03-04',
      primaryPkdCode: '6201Z',
      pkdCodes: ['6201Z', '6202Z'],
      activityAddresses: ['ul. Przykładowa 1, 00-001 Warszawa'],
    }),
  );
  expect(created.status).toBe(200);
  const createdBody = (await created.json()) as {
    data: Record<string, unknown> & { record?: Record<string, unknown> };
  };
  const record = createdBody.data.record ?? createdBody.data;
  const id = String(record.id);
  expect(record.legalName).toBe(
    'Roundtrip Registry spółka z ograniczoną odpowiedzialnością',
  );
  expect(record.tradingName).toBe('Roundtrip');
  expect(record.businessStatus).toBe('active');
  expect(dateOnly(record.businessStartDate)).toBe('2020-01-02');
  expect(dateOnly(record.businessEndDate)).toBe('2024-03-04');
  expect(record.primaryPkdCode).toBe('6201Z');
  expect(record.pkdCodes).toEqual(['6201Z', '6202Z']);
  expect(record.activityAddresses).toEqual([
    'ul. Przykładowa 1, 00-001 Warszawa',
  ]);

  const updated = await admin.fetch(
    `/crmCompanies/${id}`,
    json(
      {
        values: {
          legalName: 'Roundtrip Registry S.A.',
          businessStatus: 'suspended',
          businessEndDate: null,
          primaryPkdCode: '6311Z',
          pkdCodes: ['6311Z'],
          activityAddresses: [
            'ul. Nowa 2, 00-002 Kraków',
            'ul. Druga 3, 00-003 Gdańsk',
          ],
        },
      },
      'PATCH',
    ),
  );
  expect(updated.status).toBe(200);

  const read = await admin.fetch(
    '/crmCompanies/findMany',
    json({ filter: { id } }),
  );
  expect(read.status).toBe(200);
  const readBody = (await read.json()) as {
    data: Array<Record<string, unknown>>;
  };
  const saved = readBody.data.find((row) => row.id === id);
  expect(saved?.legalName).toBe('Roundtrip Registry S.A.');
  expect(saved?.businessStatus).toBe('suspended');
  expect(saved?.businessEndDate).toBeNull();
  expect(saved?.primaryPkdCode).toBe('6311Z');
  expect(saved?.pkdCodes).toEqual(['6311Z']);
  expect(saved?.activityAddresses).toEqual([
    'ul. Nowa 2, 00-002 Kraków',
    'ul. Druga 3, 00-003 Gdańsk',
  ]);
});

test('company intelligence is readable only for a company the caller may view', async ({
  testApp,
  app,
}) => {
  const anonymous = await testApp.request(
    `/crmCompanies/${randomUUID()}/intelligence`,
  );
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const adminCompanyId = await createCompany(
    admin,
    'Admin Registry sp. z o.o.',
  );
  const database = app.container.resolve(databaseManagerToken);
  const now = new Date();

  await database.repository('crmCompanySourceSyncs').createOne({
    values: {
      id: randomUUID(),
      companyId: adminCompanyId,
      source: 'ceidg',
      status: 'success',
      recordsFetched: 1,
      createdAt: now,
      updatedAt: now,
    },
  });
  await database.repository('crmCompanyFinancialSnapshots').createOne({
    values: {
      id: randomUUID(),
      companyId: adminCompanyId,
      financialYear: 2025,
      revenueMinor: 123456,
      netProfitMinor: -5000,
      currency: 'PLN',
      fetchedAt: now,
    },
  });
  await database.repository('crmCompanyProcurementEvents').createOne({
    values: {
      id: randomUUID(),
      companyId: adminCompanyId,
      source: 'ted',
      noticeId: 'notice-1',
      companyRole: 'supplier',
      title: 'Tender notice',
      fetchedAt: now,
    },
  });

  // One source sync per company and source, one notice per company and role.
  const duplicateSync = await database
    .repository('crmCompanySourceSyncs')
    .createOne({
      values: {
        id: randomUUID(),
        companyId: adminCompanyId,
        source: 'ceidg',
        status: 'failed',
        createdAt: now,
        updatedAt: now,
      },
    })
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(isUniqueConstraintViolation(duplicateSync)).toBe(true);
  const duplicateNotice = await database
    .repository('crmCompanyProcurementEvents')
    .createOne({
      values: {
        id: randomUUID(),
        companyId: adminCompanyId,
        source: 'ted',
        noticeId: 'notice-1',
        companyRole: 'supplier',
        title: 'Duplicate tender notice',
        fetchedAt: now,
      },
    })
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(isUniqueConstraintViolation(duplicateNotice)).toBe(true);

  const adminRead = await admin.fetch(
    `/crmCompanies/${adminCompanyId}/intelligence`,
  );
  expect(adminRead.status).toBe(200);
  const adminBody = (await adminRead.json()) as {
    data: {
      sourceSyncs: Array<Record<string, unknown>>;
      financialSnapshots: Array<Record<string, unknown>>;
      procurementEvents: Array<Record<string, unknown>>;
    };
  };
  expect(adminBody.data.sourceSyncs).toHaveLength(1);
  expect(adminBody.data.financialSnapshots).toHaveLength(1);
  expect(adminBody.data.procurementEvents).toHaveLength(1);
  // Amounts keep their integer minor-unit value through the API.
  expect(Number(adminBody.data.financialSnapshots[0].revenueMinor)).toBe(
    123456,
  );
  expect(Number(adminBody.data.financialSnapshots[0].netProfitMinor)).toBe(
    -5000,
  );

  const own = 'recordsIOwn';
  await app.container.resolve(authorizationToken).permissionSets.create({
    key: 'crm-intelligence-viewer',
    grants: [
      {
        resource: { type: 'composite', id: 'crm.companies' },
        actions: ['view', 'create'].map((action) => ({
          action,
          policy: { type: 'composite', scopes: { companies: own } },
        })),
      },
    ],
  });
  const username = `intelviewer${Date.now()}`;
  await createUser(admin, username, {
    app: ['member', 'crm-intelligence-viewer'],
  });
  const viewer = await signIn(testApp, { username, password });

  const ownCompanyId = await createCompany(
    viewer,
    'Viewer Registry sp. z o.o.',
  );
  await database.repository('crmCompanySourceSyncs').createOne({
    values: {
      id: randomUUID(),
      companyId: ownCompanyId,
      source: 'regon',
      status: 'success',
      createdAt: now,
      updatedAt: now,
    },
  });

  const ownRead = await viewer.fetch(
    `/crmCompanies/${ownCompanyId}/intelligence`,
  );
  expect(ownRead.status).toBe(200);
  const ownBody = (await ownRead.json()) as {
    data: { sourceSyncs: Array<Record<string, unknown>> };
  };
  expect(ownBody.data.sourceSyncs.map((row) => row.source)).toEqual(['regon']);

  // A company outside the role's scope answers exactly like a missing one.
  const foreignRead = await viewer.fetch(
    `/crmCompanies/${adminCompanyId}/intelligence`,
  );
  expect(foreignRead.status).toBe(404);

  const plainUsername = `plainintel${Date.now()}`;
  await createUser(admin, plainUsername, { app: ['member'] });
  const plain = await signIn(testApp, { username: plainUsername, password });
  const denied = await plain.fetch(
    `/crmCompanies/${adminCompanyId}/intelligence`,
  );
  expect(denied.status).toBe(403);
});
