import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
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
const post = () => ({
  method: 'POST',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

function recordId(body: unknown): string {
  const data = (body as { data?: { record?: { id?: string }; id?: string } })
    .data;
  const id = data?.record?.id ?? data?.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createCase(
  session: Session,
  caseNumber: string,
): Promise<string> {
  const response = await session.fetch(
    '/crmLegalCases/create',
    json({ caseNumber, title: 'Contract dispute' }),
  );
  expect(response.status).toBe(200);
  return recordId(await response.json());
}

async function createDeadline(
  session: Session,
  caseId: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const response = await session.fetch(
    '/crmLegalDeadlines/create',
    json({
      title: 'Reply to the statement of claim',
      type: 'court_procedural',
      dueAt: '2027-01-15T09:00:00.000Z',
      caseId,
      source: 'Court letter of 2026-12-01',
      calculationBasis: '14 days from the delivery of the claim',
      responsibleId: 'user-responsible',
      verificationStatus: 'unverified',
      fulfillmentStatus: 'open',
      notes: 'Prepare the reply with the client',
      ...overrides,
    }),
  );
  expect(response.status).toBe(200);
  return recordId(await response.json());
}

async function register(
  session: Session,
): Promise<{
  deadlines: Array<Record<string, unknown>>;
  cases: Array<Record<string, unknown>>;
}> {
  const response = await session.fetch('/crmLegalDeadlines/list');
  expect(response.status).toBe(200);
  return (
    (await response.json()) as {
      data: {
        deadlines: Array<Record<string, unknown>>;
        cases: Array<Record<string, unknown>>;
      };
    }
  ).data;
}

test('registers legal cases and deadlines with validation and access control', async ({
  testApp,
}) => {
  const anonymous = await testApp.request('/crmLegalDeadlines/list');
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const caseNumber = `LEG/${Date.now()}/1`;
  const caseId = await createCase(admin, caseNumber);

  const duplicateCase = await admin.fetch(
    '/crmLegalCases/create',
    json({ caseNumber, title: 'Duplicate number' }),
  );
  expect(duplicateCase.status).toBe(409);

  const invalidCase = await admin.fetch(
    '/crmLegalCases/create',
    json({ caseNumber: '', title: '' }),
  );
  expect(invalidCase.status).toBe(400);

  const deadlineId = await createDeadline(admin, caseId);

  const listed = await register(admin);
  expect(listed.cases.map((row) => row.id)).toContain(caseId);
  const saved = listed.deadlines.find((row) => row.id === deadlineId);
  expect(saved).toMatchObject({
    title: 'Reply to the statement of claim',
    type: 'court_procedural',
    caseId,
    source: 'Court letter of 2026-12-01',
    calculationBasis: '14 days from the delivery of the claim',
    responsibleId: 'user-responsible',
    verificationStatus: 'unverified',
    fulfillmentStatus: 'open',
    notes: 'Prepare the reply with the client',
  });

  const updated = await admin.fetch(
    `/crmLegalDeadlines/${deadlineId}/update`,
    json({
      values: {
        verificationStatus: 'verified',
        fulfillmentStatus: 'in_progress',
        source: 'Amended court letter',
      },
    }),
  );
  expect(updated.status).toBe(200);
  const oneBody = (await register(admin)).deadlines.find(
    (row) => row.id === deadlineId,
  );
  expect(oneBody).toMatchObject({
    id: deadlineId,
    verificationStatus: 'verified',
    fulfillmentStatus: 'in_progress',
    source: 'Amended court letter',
  });

  const invalidType = await admin.fetch(
    '/crmLegalDeadlines/create',
    json({
      title: 'Bad type',
      type: 'not_a_type',
      dueAt: '2027-01-15T09:00:00.000Z',
      caseId,
      responsibleId: 'user-responsible',
    }),
  );
  expect(invalidType.status).toBe(400);

  const invalidDate = await admin.fetch(
    '/crmLegalDeadlines/create',
    json({
      title: 'Bad date',
      type: 'contractual',
      dueAt: 'not-a-date',
      caseId,
      responsibleId: 'user-responsible',
    }),
  );
  expect(invalidDate.status).toBe(400);

  const missingTitle = await admin.fetch(
    '/crmLegalDeadlines/create',
    json({
      type: 'contractual',
      dueAt: '2027-01-15T09:00:00.000Z',
      caseId,
      responsibleId: 'user-responsible',
    }),
  );
  expect(missingTitle.status).toBe(400);

  const unknownCase = await admin.fetch(
    '/crmLegalDeadlines/create',
    json({
      title: 'Unknown case',
      type: 'contractual',
      dueAt: '2027-01-15T09:00:00.000Z',
      caseId: 'missing-case',
      responsibleId: 'user-responsible',
    }),
  );
  expect(unknownCase.status).toBe(403);

  const missingUpdate = await admin.fetch(
    `/crmLegalDeadlines/${randomUUID()}/update`,
    json({ values: { title: 'Gone' } }),
  );
  expect(missingUpdate.status).toBe(404);

  const username = `legalreader${Date.now()}`;
  const createdUser = await admin.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Legal-permission-test-123!',
      roleScopes: { app: ['member'] },
    }),
  );
  expect(createdUser.status).toBe(201);
  const reader = await signIn(testApp, {
    username,
    password: 'Legal-permission-test-123!',
  });
  expect((await reader.fetch('/crmLegalDeadlines/list')).status).toBe(403);
  expect(
    (
      await reader.fetch(
        '/crmLegalDeadlines/create',
        json({
          title: 'Denied',
          type: 'other',
          dueAt: '2027-01-15T09:00:00.000Z',
          caseId,
          responsibleId: 'user-responsible',
        }),
      )
    ).status,
  ).toBe(403);

  const deleted = await admin.fetch(
    `/crmLegalDeadlines/${deadlineId}/delete`,
    post(),
  );
  expect(deleted.status).toBe(200);
  expect((await register(admin)).deadlines.map((row) => row.id)).not.toContain(
    deadlineId,
  );
});
