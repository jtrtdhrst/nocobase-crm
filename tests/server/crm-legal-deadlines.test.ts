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

async function register(session: Session): Promise<{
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

test('requires a second person to confirm a critical deadline before verification', async ({
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const caseId = await createCase(admin, `LEG/${Date.now()}/2`);
  const deadlineById = async (id: string) =>
    (await register(admin)).deadlines.find((row) => row.id === id);

  // A critical deadline cannot be verified before anyone confirmed it.
  const criticalId = await createDeadline(admin, caseId, { isCritical: true });
  const blocked = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/update`,
    json({ values: { verificationStatus: 'verified' } }),
  );
  expect(blocked.status).toBe(400);
  expect(
    ((await blocked.json()) as { error: { reason: string } }).error.reason,
  ).toBe('LEGAL_SECOND_CONFIRMATION_REQUIRED');
  expect((await deadlineById(criticalId))?.verificationStatus).toBe(
    'unverified',
  );

  // A critical deadline cannot be created already verified either.
  const createVerified = await admin.fetch(
    '/crmLegalDeadlines/create',
    json({
      title: 'Created as verified',
      type: 'other',
      dueAt: '2027-01-15T09:00:00.000Z',
      caseId,
      responsibleId: 'user-responsible',
      isCritical: true,
      verificationStatus: 'verified',
    }),
  );
  expect(createVerified.status).toBe(400);
  expect(
    ((await createVerified.json()) as { error: { reason: string } }).error
      .reason,
  ).toBe('LEGAL_SECOND_CONFIRMATION_REQUIRED');

  // Only a critical deadline takes a confirmation.
  const normalId = await createDeadline(admin, caseId);
  const confirmNormal = await admin.fetch(
    `/crmLegalDeadlines/${normalId}/confirm`,
    json({ outcome: 'confirmed' }),
  );
  expect(confirmNormal.status).toBe(400);
  expect(
    ((await confirmNormal.json()) as { error: { reason: string } }).error
      .reason,
  ).toBe('LEGAL_DEADLINE_NOT_CRITICAL');
  const normalVerified = await admin.fetch(
    `/crmLegalDeadlines/${normalId}/update`,
    json({ values: { verificationStatus: 'verified' } }),
  );
  expect(normalVerified.status).toBe(200);
  expect((await deadlineById(normalId))?.verificationStatus).toBe('verified');

  // The responsible person cannot confirm their own deadline.
  const selfId = await createDeadline(admin, caseId, {
    isCritical: true,
    responsibleId: admin.user.id,
  });
  const selfConfirm = await admin.fetch(
    `/crmLegalDeadlines/${selfId}/confirm`,
    json({ outcome: 'confirmed' }),
  );
  expect(selfConfirm.status).toBe(403);
  expect(
    ((await selfConfirm.json()) as { error: { reason: string } }).error.reason,
  ).toBe('LEGAL_SECOND_CONFIRMATION_SELF_DENIED');

  // A rejection is recorded but does not unlock verification.
  const rejected = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/confirm`,
    json({ outcome: 'rejected', note: 'The due date looks wrong' }),
  );
  expect(rejected.status).toBe(200);
  const afterRejection = await deadlineById(criticalId);
  expect(afterRejection).toMatchObject({
    confirmedById: admin.user.id,
    confirmationOutcome: 'rejected',
    confirmationNote: 'The due date looks wrong',
  });
  expect(afterRejection?.confirmedAt).toBeTruthy();
  const blockedAfterRejection = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/update`,
    json({ values: { verificationStatus: 'verified' } }),
  );
  expect(blockedAfterRejection.status).toBe(400);

  // A second person's confirmation unlocks verification and stays readable.
  const confirmed = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/confirm`,
    json({ outcome: 'confirmed', note: 'Checked against the court letter' }),
  );
  expect(confirmed.status).toBe(200);
  const verified = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/update`,
    json({ values: { verificationStatus: 'verified' } }),
  );
  expect(verified.status).toBe(200);
  expect(await deadlineById(criticalId)).toMatchObject({
    verificationStatus: 'verified',
    isCritical: true,
    confirmedById: admin.user.id,
    confirmationOutcome: 'confirmed',
    confirmationNote: 'Checked against the court letter',
  });

  // A confirmation cannot be replaced while the deadline is verified.
  const lateConfirm = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/confirm`,
    json({ outcome: 'rejected' }),
  );
  expect(lateConfirm.status).toBe(400);
  expect(
    ((await lateConfirm.json()) as { error: { reason: string } }).error.reason,
  ).toBe('LEGAL_DEADLINE_ALREADY_VERIFIED');

  // Changing the responsible person or the critical flag clears it again.
  const unverified = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/update`,
    json({ values: { verificationStatus: 'unverified' } }),
  );
  expect(unverified.status).toBe(200);
  const responsibleChanged = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/update`,
    json({ values: { responsibleId: 'user-other' } }),
  );
  expect(responsibleChanged.status).toBe(200);
  const afterResponsibleChange = await deadlineById(criticalId);
  expect(afterResponsibleChange).toMatchObject({
    responsibleId: 'user-other',
    confirmedById: null,
    confirmationOutcome: null,
  });
  const blockedAgain = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/update`,
    json({ values: { verificationStatus: 'verified' } }),
  );
  expect(blockedAgain.status).toBe(400);

  const deleted = await admin.fetch(
    `/crmLegalDeadlines/${criticalId}/delete`,
    post(),
  );
  expect(deleted.status).toBe(200);
});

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
