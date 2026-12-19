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
const get = () => ({
  method: 'GET',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createCompany(session: Session): Promise<string> {
  const response = await session.fetch(
    '/crmCompanies/create',
    json({ name: 'Lead prospect company' }),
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
  companyId: string,
): Promise<string> {
  const response = await session.fetch(
    '/crmContacts/create',
    json({
      companyId,
      firstName: 'Ada',
      lastName: 'Lovelace',
    }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createTask(session: Session): Promise<string> {
  const response = await session.fetch(
    '/crmTasks/create',
    json({ subject: 'Existing task to link' }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createUser(session: Session, username: string): Promise<void> {
  const response = await session.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Lead-permission-test-123!',
      roleScopes: { app: ['member'] },
    }),
  );
  expect(response.status).toBe(201);
}

test('creates and edits leads, links tasks, converts once, and enforces access', async ({
  testApp,
}) => {
  const anonymous = await testApp.request('/crmLeads/findMany', json({}));
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyId = await createCompany(admin);
  const contactId = await createContact(admin, companyId);
  const optionsResponse = await admin.fetch(
    '/crmLeads/options?purpose=viewRelated',
    get(),
  );
  expect(optionsResponse.status).toBe(200);
  const optionsBody = (await optionsResponse.json()) as {
    data: {
      companies: Array<{ id: string }>;
      contacts: Array<{ id: string }>;
    };
  };
  expect(optionsBody.data.companies.map((company) => company.id)).toContain(
    companyId,
  );
  expect(optionsBody.data.contacts.map((contact) => contact.id)).toContain(
    contactId,
  );
  const title = `Analytics lead ${Date.now()}`;
  const createKey = idempotencyKey();
  const createResponse = await admin.fetch(
    '/crmLeads/create',
    json(
      {
        title,
        companyId,
        contactId,
        labels: ['HOT LEAD', 'WARM', 'HOT LEAD'],
      },
      createKey,
    ),
  );
  expect(createResponse.status).toBe(200);
  const createdBody = (await createResponse.json()) as {
    data: { id: string };
  };
  const leadId = createdBody.data.id;
  expect(leadId).toBeTruthy();

  const replay = await admin.fetch(
    '/crmLeads/create',
    json(
      {
        title,
        companyId,
        contactId,
        labels: ['HOT LEAD', 'WARM', 'HOT LEAD'],
      },
      createKey,
    ),
  );
  expect(replay.status).toBe(200);
  expect(((await replay.json()) as { data: { id: string } }).data.id).toBe(
    leadId,
  );

  const leadsResponse = await admin.fetch('/crmLeads/findMany', json({}));
  expect(leadsResponse.status).toBe(200);
  const leadsBody = (await leadsResponse.json()) as {
    data: Array<{
      id: string;
      title: string;
      companyId: string;
      contactId: string;
      labels: string[];
      ownerId: string;
    }>;
  };
  const lead = leadsBody.data.find((row) => row.id === leadId);
  expect(lead).toMatchObject({
    title,
    companyId,
    contactId,
    labels: ['HOT LEAD', 'WARM'],
    ownerId: admin.user.id,
  });

  const updateResponse = await admin.fetch(
    `/crmLeads/${leadId}/update`,
    json({ labels: ['COLD', 'WEBSITE LEADS'] }),
  );
  expect(updateResponse.status).toBe(200);

  const createTaskKey = idempotencyKey();
  const createdTaskResponse = await admin.fetch(
    `/crmLeads/${leadId}/createTask`,
    json({ subject: 'Call the analytics prospect' }, createTaskKey),
  );
  expect(createdTaskResponse.status).toBe(200);
  const createdTask = (await createdTaskResponse.json()) as {
    data: { id: string };
  };
  const leadTaskId = createdTask.data.id;
  const replayCreatedTask = await admin.fetch(
    `/crmLeads/${leadId}/createTask`,
    json({ subject: 'Call the analytics prospect' }, createTaskKey),
  );
  expect(replayCreatedTask.status).toBe(200);
  expect(
    ((await replayCreatedTask.json()) as { data: { id: string } }).data.id,
  ).toBe(leadTaskId);

  const existingTaskId = await createTask(admin);
  const linkableTasksResponse = await admin.fetch(
    '/crmLeads/linkableTasks',
    get(),
  );
  expect(linkableTasksResponse.status).toBe(200);
  const linkableTasks = (await linkableTasksResponse.json()) as {
    data: Array<{ id: string; leadId: string | null }>;
  };
  expect(
    linkableTasks.data.find((task) => task.id === existingTaskId)?.leadId,
  ).toBeNull();
  const linkTaskKey = idempotencyKey();
  const linkedResponse = await admin.fetch(
    `/crmLeads/${leadId}/linkTask`,
    json({ taskId: existingTaskId }, linkTaskKey),
  );
  expect(linkedResponse.status).toBe(200);
  const replayLinkedTask = await admin.fetch(
    `/crmLeads/${leadId}/linkTask`,
    json({ taskId: existingTaskId }, linkTaskKey),
  );
  expect(replayLinkedTask.status).toBe(200);

  const secondLeadResponse = await admin.fetch(
    '/crmLeads/create',
    json({
      title: `Second analytics lead ${Date.now()}`,
      companyId,
      labels: [],
    }),
  );
  expect(secondLeadResponse.status).toBe(200);
  const secondLeadId = (
    (await secondLeadResponse.json()) as { data: { id: string } }
  ).data.id;
  const relinkedTask = await admin.fetch(
    `/crmLeads/${secondLeadId}/linkTask`,
    json({ taskId: existingTaskId }),
  );
  expect(relinkedTask.status).toBe(409);

  const linkedTasksResponse = await admin.fetch(
    `/crmLeads/${leadId}/tasks`,
    get(),
  );
  expect(linkedTasksResponse.status).toBe(200);
  const linkedTasks = (await linkedTasksResponse.json()) as {
    data: Array<{ id: string; leadId: string }>;
  };
  expect(linkedTasks.data.map((task) => task.id)).toEqual(
    expect.arrayContaining([leadTaskId, existingTaskId]),
  );
  expect(linkedTasks.data.every((task) => task.leadId === leadId)).toBe(true);
  const secondLeadTasksResponse = await admin.fetch(
    `/crmLeads/${secondLeadId}/tasks`,
    get(),
  );
  expect(secondLeadTasksResponse.status).toBe(200);
  const secondLeadTasks = (await secondLeadTasksResponse.json()) as {
    data: Array<{ id: string }>;
  };
  expect(secondLeadTasks.data.map((task) => task.id)).not.toContain(
    existingTaskId,
  );

  // A lead reaches an opportunity only after qualification.
  const unqualifiedConversion = await admin.fetch(
    `/crmLeads/${leadId}/convert`,
    { method: 'POST', headers: headers() },
  );
  expect(unqualifiedConversion.status).toBe(400);
  const qualifiedLead = await admin.fetch(
    `/crmLeads/${leadId}/update`,
    json({ prospectStatus: 'qualified' }),
  );
  expect(qualifiedLead.status).toBe(200);

  const convertKey = idempotencyKey();
  const convertedResponse = await admin.fetch(`/crmLeads/${leadId}/convert`, {
    method: 'POST',
    headers: headers(convertKey),
  });
  expect(convertedResponse.status).toBe(200);
  const converted = (await convertedResponse.json()) as {
    data: { leadId: string; opportunityId: string };
  };
  expect(converted.data.leadId).toBe(leadId);

  const opportunitiesResponse = await admin.fetch(
    '/crmOpportunities/findMany',
    json({}),
  );
  const opportunities = (await opportunitiesResponse.json()) as {
    data: Array<{
      id: string;
      companyId: string;
      contactId: string;
      title: string;
      stage: string;
    }>;
  };
  expect(
    opportunities.data.find(
      (opportunity) => opportunity.id === converted.data.opportunityId,
    ),
  ).toMatchObject({
    companyId,
    contactId,
    title,
    stage: 'new',
  });

  const convertedLead = (
    (await (await admin.fetch('/crmLeads/findMany', json({}))).json()) as {
      data: Array<Record<string, unknown>>;
    }
  ).data.find((row) => row.id === leadId);
  expect(convertedLead?.convertedOpportunityId).toBe(
    converted.data.opportunityId,
  );

  const tasksAfterConversion = await admin.fetch(
    `/crmLeads/${leadId}/tasks`,
    get(),
  );
  expect(tasksAfterConversion.status).toBe(200);
  const tasksAfterConversionBody = (await tasksAfterConversion.json()) as {
    data: Array<{ id: string }>;
  };
  expect(tasksAfterConversionBody.data.map((task) => task.id)).toEqual(
    expect.arrayContaining([leadTaskId, existingTaskId]),
  );

  const duplicateConversion = await admin.fetch(`/crmLeads/${leadId}/convert`, {
    method: 'POST',
    headers: headers(),
  });
  expect(duplicateConversion.status).toBe(409);

  const username = `leadreader${Date.now()}`;
  await createUser(admin, username);
  const reader = await signIn(testApp, {
    username,
    password: 'Lead-permission-test-123!',
  });
  const deniedRead = await reader.fetch('/crmLeads/findMany', json({}));
  expect(deniedRead.status).toBe(403);
  const deniedWrite = await reader.fetch(
    '/crmLeads/create',
    json({ title: 'Denied lead', labels: [] }),
  );
  expect(deniedWrite.status).toBe(403);
  expect(
    (await reader.fetch('/crmLeads/options?purpose=create', get())).status,
  ).toBe(403);
  expect((await reader.fetch('/crmLeads/linkableTasks', get())).status).toBe(
    403,
  );
});
