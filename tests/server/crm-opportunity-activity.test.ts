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
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': key,
  },
  body: JSON.stringify(body),
});

test('creates opportunity activities idempotently and checks both CRM grants', async ({
  app,
  request,
  testApp,
}) => {
  const anonymous = await request(
    '/crmOpportunities/private-opportunity/activities',
    json({ subject: 'Anonymous activity' }),
  );
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyResponse = await admin.fetch(
    '/crmCompanies/create',
    json({ name: 'Opportunity activity test company' }),
  );
  expect(companyResponse.status).toBe(200);
  const companyBody = (await companyResponse.json()) as {
    data: { id?: string; record?: { id: string } };
  };
  const companyId = companyBody.data.record?.id ?? companyBody.data.id;
  expect(companyId).toBeTruthy();

  const opportunityResponse = await admin.fetch(
    '/crmOpportunities/create',
    json({
      title: 'Opportunity activity permission test',
      companyId,
      amountCents: 470000,
      currency: 'PLN',
    }),
  );
  expect(opportunityResponse.status).toBe(200);
  const opportunityBody = (await opportunityResponse.json()) as {
    data: { id?: string; record?: { id: string } };
  };
  const opportunityId =
    opportunityBody.data.record?.id ?? opportunityBody.data.id;
  expect(opportunityId).toBeTruthy();

  const opportunityView = await admin.fetch(
    `/crmOpportunities/${opportunityId}/view`,
  );
  expect(opportunityView.status).toBe(200);
  const opportunityViewBody = (await opportunityView.json()) as {
    data: {
      state: string;
      record: { id: string; title: string; amountCents: number };
      history: { transitions: readonly unknown[] };
    };
  };
  expect(opportunityViewBody.data).toMatchObject({
    state: 'new',
    record: {
      id: opportunityId,
      title: 'Opportunity activity permission test',
      amountCents: 470000,
    },
  });
  expect(opportunityViewBody.data.history.transitions).toHaveLength(1);

  await app.container.resolve(authorizationToken).permissionSets.create({
    key: 'crm-activity-writer',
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
      {
        resource: { type: 'composite', id: 'crm.tasks' },
        actions: [
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: { tasks: 'allRecords', companies: 'allRecords' },
            },
          },
          {
            action: 'edit',
            policy: {
              type: 'composite',
              scopes: { tasks: 'allRecords' },
            },
          },
        ],
      },
    ],
  });

  const createUser = async (
    username: string,
    roleScopes: Record<string, string[]>,
  ) => {
    const response = await admin.fetch('/users', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'Idempotency-Key': idempotencyKey(),
      },
      body: JSON.stringify({
        name: username,
        username,
        email: `${username}@example.test`,
        password: 'CRM-activity-123!',
        roleScopes,
      }),
    });
    expect(response.status).toBe(201);
  };

  await createUser('crmactivitywriter', {
    app: ['member', 'crm-activity-writer'],
  });
  const writer = await signIn(testApp, {
    username: 'crmactivitywriter',
    password: 'CRM-activity-123!',
  });

  const path = `/crmOpportunities/${opportunityId}/activities`;
  const input = {
    subject: 'Prepare a revised proposal',
    activityType: 'meeting',
    description: 'Review pricing with the account team.',
    dueAt: '2030-01-02T03:04:05.000Z',
  };
  const key = idempotencyKey();
  const first = await writer.fetch(path, json(input, key));
  expect(first.status).toBe(200);
  const firstBody = (await first.json()) as {
    data: { id?: string; record?: { id: string } };
  };
  const activityId = firstBody.data.record?.id ?? firstBody.data.id;
  expect(activityId).toBeTruthy();

  const replay = await writer.fetch(path, json(input, key));
  expect(replay.status).toBe(200);
  const replayBody = (await replay.json()) as {
    data: { id?: string; record?: { id: string } };
  };
  expect(replayBody.data.record?.id ?? replayBody.data.id).toBe(activityId);

  const conflictingReplay = await writer.fetch(
    path,
    json({ ...input, subject: 'A different activity' }, key),
  );
  expect(conflictingReplay.status).toBe(409);

  const taskList = await admin.fetch(
    '/crmTasks/findMany',
    json({ filter: { opportunityId } }),
  );
  expect(taskList.status).toBe(200);
  const taskListBody = (await taskList.json()) as {
    data: { id: string; subject: string; opportunityId: string }[];
  };
  expect(taskListBody.data).toEqual([
    expect.objectContaining({
      id: activityId,
      subject: input.subject,
      activityType: input.activityType,
      opportunityId,
      dueAt: input.dueAt,
    }),
  ]);

  const taskTypeUpdate = await writer.fetch(
    '/crmTasks/updateOne',
    json({
      filter: { id: activityId },
      values: { activityType: 'call' },
    }),
  );
  expect(taskTypeUpdate.status).toBe(200);
  const updatedTaskList = await admin.fetch(
    '/crmTasks/findMany',
    json({ filter: { opportunityId } }),
  );
  const updatedTaskListBody = (await updatedTaskList.json()) as {
    data: { id: string; activityType: string }[];
  };
  expect(updatedTaskListBody.data).toEqual([
    expect.objectContaining({ id: activityId, activityType: 'call' }),
  ]);

  const writerCannotReadActivities = await writer.fetch(
    '/crmTasks/findMany',
    json({ filter: { opportunityId } }),
  );
  expect(writerCannotReadActivities.status).toBe(403);

  await createUser('crmactivitydenied', { app: ['member'] });
  const deniedUser = await signIn(testApp, {
    username: 'crmactivitydenied',
    password: 'CRM-activity-123!',
  });
  const deniedResponse = await deniedUser.fetch(path, json(input));
  expect(deniedResponse.status).toBe(403);
});
