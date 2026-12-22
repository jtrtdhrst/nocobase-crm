import { createHmac, randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { databaseManagerToken } from '@nocobase/db';
import { createStandaloneServer } from '../../server/standalone.js';
import {
  createCrmIntakeOutbox,
  type CrmIntakeOutboxPayload,
} from '../../server/providers/crm-intake-outbox.js';
import {
  crmIntakeToken,
  runExternalIntakeReceipt,
  SYSTEM_INTAKE_POLICIES,
  type CrmSystemContext,
} from '../../server/providers/crm-intake.js';

const SECRET = 'test-intake-secret-at-least-32-characters';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
    crmIntake: {
      hmacSecret: SECRET,
      ownerId: 'intake-owner',
      rateLimitMax: 1000,
    },
  },
});

const idempotencyKey = () => `${Date.now()}.${randomUUID()}`;
const sessionHeaders = (key = idempotencyKey()) => ({
  'content-type': 'application/json',
  origin: 'http://localhost',
  'Idempotency-Key': key,
});

function sign(
  rawBody: string,
  eventId: string,
  timestamp = Date.now(),
): Record<string, string> {
  const signature = createHmac('sha256', SECRET)
    .update(`${timestamp}.${eventId}.${rawBody}`)
    .digest('hex');
  return {
    'content-type': 'application/json',
    'x-crm-event-id': eventId,
    'x-crm-timestamp': String(timestamp),
    'x-crm-signature': signature,
  };
}

function signedRequest(
  body: unknown,
  options: {
    eventId?: string;
    timestamp?: number;
    signature?: string;
    rawBody?: string;
  } = {},
): { method: string; headers: Record<string, string>; body: string } {
  const rawBody = options.rawBody ?? JSON.stringify(body);
  const eventId = options.eventId ?? randomUUID();
  const headers = sign(rawBody, eventId, options.timestamp);
  if (options.signature) headers['x-crm-signature'] = options.signature;
  return { method: 'POST', headers, body: rawBody };
}

const inquiry = (overrides: Record<string, unknown> = {}) => ({
  name: 'Anna Nowak',
  email: 'anna.nowak@example.test',
  phone: '+48 500 100 200',
  subject: 'Request for legal advice',
  message: 'I need help with a contract dispute.',
  ...overrides,
});

test('rejects an unsigned, wrongly signed or stale intake request', async ({
  testApp,
}) => {
  const unsigned = await testApp.request('/crm/intake/legal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(inquiry()),
  });
  expect(unsigned.status).toBe(401);

  const wrongSignature = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry(), { signature: 'a'.repeat(64) }),
  );
  expect(wrongSignature.status).toBe(401);

  const stale = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry(), { timestamp: Date.now() - 10 * 60 * 1000 }),
  );
  expect(stale.status).toBe(401);

  const future = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry(), { timestamp: Date.now() + 10 * 60 * 1000 }),
  );
  expect(future.status).toBe(401);

  // The signature covers the exact bytes, not a re-serialized body.
  const tampered = await testApp.request('/crm/intake/legal', {
    ...signedRequest(inquiry()),
    body: JSON.stringify(inquiry({ subject: 'Tampered subject' })),
  });
  expect(tampered.status).toBe(401);
});

test('accepts one event, replays it, and rejects a changed payload', async ({
  testApp,
}) => {
  const eventId = randomUUID();
  const accepted = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry(), { eventId }),
  );
  expect(accepted.status).toBe(201);
  expect(await accepted.json()).toEqual({ data: { accepted: true } });

  const replay = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry(), { eventId }),
  );
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({ data: { accepted: true } });

  const changed = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry({ subject: 'A different subject' }), { eventId }),
  );
  expect(changed.status).toBe(409);
  const changedBody = (await changed.json()) as {
    error: { reason: string };
  };
  expect(changedBody.error.reason).toBe('CRM_INTAKE_EVENT_CONFLICT');
});

test('validates the allowlisted payload, enums and size', async ({
  testApp,
}) => {
  const unknownField = await testApp.request(
    '/crm/intake/legal',
    signedRequest({ ...inquiry(), stage: 'won' }),
  );
  expect(unknownField.status).toBe(400);

  const invalidEmail = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry({ email: 'not-an-email' })),
  );
  expect(invalidEmail.status).toBe(400);

  const oversized = await testApp.request(
    '/crm/intake/legal',
    signedRequest(inquiry({ message: 'x'.repeat(40 * 1024) })),
  );
  expect(oversized.status).toBe(413);
});

test('creates a lead, matches the contact by email and links an existing company', async ({
  testApp,
  connection,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const company = await admin.fetch('/crmCompanies/create', {
    method: 'POST',
    headers: sessionHeaders(),
    body: JSON.stringify({ name: 'Intake Existing Company' }),
  });
  expect(company.status).toBe(200);
  const companyBody = (await company.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const companyId = companyBody.data.record?.id ?? companyBody.data.id;
  expect(companyId).toBeTruthy();

  const subject = `Legal inquiry ${Date.now()}`;
  // A unique address keeps this test independent of contacts other tests made,
  // while the second inquiry below still proves e-mail normalization.
  const email = `company.link.${Date.now()}@example.test`;
  const accepted = await testApp.request(
    '/crm/intake/legal',
    signedRequest(
      inquiry({
        email,
        companyName: 'Intake Existing Company',
        subject,
      }),
    ),
  );
  expect(accepted.status).toBe(201);

  const lead = await connection
    .repository('crmLeads')
    .findOne({ filter: { title: subject } });
  expect(lead).toMatchObject({
    companyId,
    ownerId: 'intake-owner',
    intakeSource: 'website',
    prospectStatus: 'new',
  });
  const contactId = lead?.contactId as string;
  expect(
    await connection
      .repository('crmContacts')
      .findOne({ filter: { id: contactId } }),
  ).toMatchObject({
    email,
    companyId,
  });
  const relationship = await connection
    .repository('crmClientRelationships')
    .findOne({
      filter: {
        leadId: String(lead?.id),
        contactId,
        companyId,
        partyRole: 'client',
      },
    });
  expect(relationship).toBeTruthy();

  // A second inquiry from the same address reuses the contact and creates no
  // second company.
  const before = await connection.repository('crmCompanies').count();
  const second = await testApp.request(
    '/crm/intake/legal',
    signedRequest(
      inquiry({ email: email.toUpperCase(), subject: `${subject} 2` }),
    ),
  );
  expect(second.status).toBe(201);
  const secondLead = await connection
    .repository('crmLeads')
    .findOne({ filter: { title: `${subject} 2` } });
  expect(secondLead?.contactId).toBe(contactId);
  expect(await connection.repository('crmCompanies').count()).toBe(before);
});

test('links no company for a free-text organization that does not exist', async ({
  testApp,
  connection,
}) => {
  const subject = `Private person ${Date.now()}`;
  const accepted = await testApp.request(
    '/crm/intake/legal',
    signedRequest(
      inquiry({
        email: `private.${Date.now()}@example.test`,
        companyName: 'Never Created Company',
        subject,
      }),
    ),
  );
  expect(accepted.status).toBe(201);
  const lead = await connection
    .repository('crmLeads')
    .findOne({ filter: { title: subject } });
  expect(lead?.companyId ?? null).toBeNull();
  expect(lead?.contactId).toBeTruthy();
  expect(
    await connection
      .repository('crmCompanies')
      .findOne({ filter: { name: 'Never Created Company' } }),
  ).toBeUndefined();
});

test('a failed intake transaction leaves no lead, relation or receipt', async ({
  app,
}) => {
  const connection = app.container.resolve(databaseManagerToken).connection();
  const intake = app.container.resolve(crmIntakeToken);
  const eventId = randomUUID();
  const title = `Rolled back ${Date.now()}`;
  const context: CrmSystemContext = {
    kind: 'system',
    source: 'website',
    ownerId: 'intake-owner',
    policies: SYSTEM_INTAKE_POLICIES,
    deny: () => new Error('denied'),
  };
  await expect(
    runExternalIntakeReceipt(
      {
        connection,
        source: 'website',
        eventId,
        payloadHash: 'a'.repeat(64),
        receiptRetentionMs: 3_600_000,
        execute: async (tx) => {
          await intake.createLegalIntake(
            tx,
            context,
            inquiry({ subject: title, email: `${eventId}@example.test` }),
          );
          throw new Error('required step failed');
        },
      },
      (conflict) => new Error(conflict.reason),
    ),
  ).rejects.toThrow('required step failed');
  expect(
    await connection.repository('crmLeads').count({ filter: { title } }),
  ).toBe(0);
  expect(
    await connection
      .repository('crmContacts')
      .count({ filter: { email: `${eventId}@example.test` } }),
  ).toBe(0);
  expect(
    await connection
      .repository('crmIntakeReceipts')
      .count({ filter: { eventId } }),
  ).toBe(0);
});

test('concurrent conversions create one opportunity with the initial lifecycle state', async ({
  testApp,
  connection,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const company = await admin.fetch('/crmCompanies/create', {
    method: 'POST',
    headers: sessionHeaders(),
    body: JSON.stringify({ name: 'Concurrent Convert Company' }),
  });
  const companyBody = (await company.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const companyId = companyBody.data.record?.id ?? companyBody.data.id;
  expect(companyId).toBeTruthy();
  const leadTitle = `Concurrent lead ${Date.now()}`;
  const lead = await admin.fetch('/crmLeads/create', {
    method: 'POST',
    headers: sessionHeaders(),
    body: JSON.stringify({
      title: leadTitle,
      companyId: companyId,
      labels: [],
    }),
  });
  expect(lead.status).toBe(200);
  const leadId = ((await lead.json()) as { data: { id: string } }).data.id;

  // main's conversion guard: a lead reaches an opportunity only after a
  // human qualification, so qualify it before racing two conversions.
  const qualified = await admin.fetch(`/crmLeads/${leadId}/update`, {
    method: 'POST',
    headers: sessionHeaders(),
    body: JSON.stringify({ prospectStatus: 'qualified' }),
  });
  expect(qualified.status).toBe(200);

  const [first, second] = await Promise.all([
    admin.fetch(`/crmLeads/${leadId}/convert`, {
      method: 'POST',
      headers: sessionHeaders(),
    }),
    admin.fetch(`/crmLeads/${leadId}/convert`, {
      method: 'POST',
      headers: sessionHeaders(),
    }),
  ]);
  expect([first.status, second.status].sort()).toEqual([200, 409]);
  const successful = first.status === 200 ? first : second;
  const opportunityId = (
    (await successful.json()) as { data: { opportunityId: string } }
  ).data.opportunityId;

  // The losing conversion rolled its opportunity back: the lead produced
  // exactly one opportunity, not one per concurrent request.
  const opportunities = await connection
    .repository('crmOpportunities')
    .findMany({ filter: { title: leadTitle } });
  expect(opportunities).toHaveLength(1);
  expect(opportunities[0]).toMatchObject({
    id: opportunityId,
    stage: 'new',
    lifecycleVersion: 1,
    lifecycleDefinition: 'crmOpportunities',
    companyId: companyId,
  });
  expect(
    await connection
      .repository('crmClientRelationships')
      .count({ filter: { opportunityId, partyRole: 'client' } }),
  ).toBe(1);
});

const outboxPayload: CrmIntakeOutboxPayload = {
  leadId: 'lead-1',
  ownerId: 'intake-owner',
  title: 'Outbox test',
  source: 'website',
};

test('a failing delivery stays pending and a retry delivers it once', async ({
  database,
}) => {
  let attempts = 0;
  const outbox = createCrmIntakeOutbox({
    database,
    maxAttempts: 3,
    deliver: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('worker unavailable');
    },
  });
  const id = await database.transaction((tx) =>
    outbox.enqueue(tx, {
      source: 'website',
      eventId: randomUUID(),
      kind: 'test-effect',
      payload: outboxPayload,
    }),
  );

  await expect(outbox.process(id)).rejects.toThrow('worker unavailable');
  let row = await database
    .repository('crmIntakeOutbox')
    .findOne({ filter: { id } });
  expect(row).toMatchObject({ status: 'pending', attempts: 1 });
  expect(String(row?.error)).toContain('worker unavailable');

  await expect(outbox.process(id)).resolves.toBe('delivered');
  row = await database
    .repository('crmIntakeOutbox')
    .findOne({ filter: { id } });
  expect(row).toMatchObject({ status: 'delivered', attempts: 2 });
  expect(row?.processedAt).toBeTruthy();

  await expect(outbox.process(id)).resolves.toBe('skipped');
  expect(attempts).toBe(2);
});

test('an exhausted delivery is terminal and not retried again', async ({
  database,
}) => {
  const outbox = createCrmIntakeOutbox({
    database,
    maxAttempts: 1,
    deliver: async () => {
      throw new Error('permanent failure');
    },
  });
  const id = await database.transaction((tx) =>
    outbox.enqueue(tx, {
      source: 'website',
      eventId: randomUUID(),
      kind: 'test-effect',
      payload: outboxPayload,
    }),
  );
  await expect(outbox.process(id)).rejects.toThrow('permanent failure');
  const row = await database
    .repository('crmIntakeOutbox')
    .findOne({ filter: { id } });
  expect(row).toMatchObject({ status: 'failed', attempts: 1 });
  await expect(outbox.process(id)).resolves.toBe('skipped');
});

test('an afterCommit callback error does not undo the committed outbox row', async ({
  database,
}) => {
  const outbox = createCrmIntakeOutbox({
    database,
    maxAttempts: 3,
    deliver: async () => undefined,
  });
  let id = '';
  await database
    .transaction(async (tx) => {
      id = await outbox.enqueue(tx, {
        source: 'website',
        eventId: randomUUID(),
        kind: 'test-effect',
        payload: outboxPayload,
      });
      tx.afterCommit(() => {
        throw new Error('after commit callback failed');
      });
    })
    .catch(() => undefined);
  expect(id).toBeTruthy();
  expect(
    await database.repository('crmIntakeOutbox').findOne({ filter: { id } }),
  ).toBeTruthy();
});
