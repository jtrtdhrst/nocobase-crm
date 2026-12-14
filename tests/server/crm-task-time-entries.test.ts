import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { databaseManagerToken } from '@nocobase/db';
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

async function createTask(session: Awaited<ReturnType<typeof signIn>>) {
  const response = await session.fetch(
    '/crmTasks/create',
    json({ subject: 'Track time acceptance task' }),
  );
  expect(response.status).toBeLessThan(300);
  const body = (await response.json()) as {
    data: { id?: string; record?: { id: string } };
  };
  return body.data.record?.id ?? body.data.id;
}

async function createUser(
  session: Awaited<ReturnType<typeof signIn>>,
  username: string,
  roles: string[],
) {
  const response = await session.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Task-time-test-123!',
      roleScopes: { app: roles },
    }),
  );
  expect(response.status).toBe(201);
}

test('persists task status, manual and timer entries, user links and totals', async ({
  app,
  testApp,
}) => {
  const anonymousTotals = await testApp.request('/crmTasks/timeTotals');
  expect(anonymousTotals.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const taskId = await createTask(admin);
  expect(taskId).toBeTruthy();

  const moved = await admin.fetch(
    '/crmTasks/updateOne',
    json({ filter: { id: taskId }, values: { status: 'in_progress' } }),
  );
  expect(moved.status).toBe(200);
  const tasksResponse = await admin.fetch('/crmTasks/findMany', json({}));
  const tasks = (await tasksResponse.json()) as {
    data: Array<{ id: string; status: string }>;
  };
  expect(tasks.data.find((task) => task.id === taskId)?.status).toBe(
    'in_progress',
  );

  const startedAt = new Date('2026-12-14T09:00:00.000Z');
  const manualValues = {
    startedAt: startedAt.toISOString(),
    endedAt: new Date(
      startedAt.getTime() + 3 * 3600_000 + 20 * 60_000,
    ).toISOString(),
    note: 'Planning follow-up',
    tags: ['planning', 'customer'],
  };
  const manualKey = idempotencyKey();
  const manual = await admin.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    json(manualValues, manualKey),
  );
  expect(manual.status).toBe(200);
  const manualBody = (await manual.json()) as {
    data: {
      id: string;
      taskId: string;
      userId: string;
      durationSeconds: number;
    };
  };
  expect(manualBody.data.taskId).toBe(taskId);
  expect(manualBody.data.userId).toBe(admin.user.id);
  expect(manualBody.data.durationSeconds).toBe(12_000);

  const replay = await admin.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    json(manualValues, manualKey),
  );
  expect(replay.status).toBe(200);
  expect(((await replay.json()) as { data: { id: string } }).data.id).toBe(
    manualBody.data.id,
  );

  const timerStart = new Date('2026-12-14T12:20:00.000Z');
  const timer = await admin.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    json({
      startedAt: timerStart.toISOString(),
      endedAt: new Date(timerStart.getTime() + 3_000).toISOString(),
    }),
  );
  expect(timer.status).toBe(200);
  expect(
    ((await timer.json()) as { data: { durationSeconds: number } }).data
      .durationSeconds,
  ).toBe(3);

  const entriesResponse = await admin.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    get(),
  );
  expect(entriesResponse.status).toBe(200);
  const entries = (await entriesResponse.json()) as {
    data: {
      entries: Array<{
        id: string;
        userId: string;
        durationSeconds: number;
        note?: string;
        tags?: string[];
      }>;
      totalSeconds: number;
    };
  };
  expect(entries.data.entries).toHaveLength(2);
  expect(entries.data.entries[0].userId).toBe(admin.user.id);
  expect(entries.data.entries.map((entry) => entry.durationSeconds)).toEqual(
    expect.arrayContaining([12_000, 3]),
  );
  expect(entries.data.entries.find((entry) => entry.note)?.tags).toEqual([
    'planning',
    'customer',
  ]);
  expect(entries.data.totalSeconds).toBe(12_003);

  const totalsResponse = await admin.fetch('/crmTasks/timeTotals', get());
  expect(totalsResponse.status).toBe(200);
  const totals = (await totalsResponse.json()) as {
    data: Array<{ taskId: string; totalSeconds: number }>;
  };
  expect(
    totals.data.find((total) => total.taskId === taskId)?.totalSeconds,
  ).toBe(12_003);

  const connection = app.container.resolve(databaseManagerToken).connection();
  const additionalTasks = Array.from({ length: 100 }, (_, index) => ({
    id: randomUUID(),
    subject: `Visible total task ${index}`,
    status: 'open',
    statusChangedAt: new Date(),
    ownerId: String(admin.user.id),
  }));
  await connection
    .repository('crmTasks')
    .createMany({ values: additionalTasks });
  const firstHundred = await connection.repository('crmTasks').findMany({
    limit: 100,
    select: (select) => select.fields('id'),
  });
  const beyondFirstHundred = additionalTasks.find(
    (task) => !firstHundred.some((visible) => visible.id === task.id),
  );
  expect(beyondFirstHundred).toBeDefined();
  const beyondStartedAt = new Date('2026-12-14T13:00:00.000Z');
  const beyondEntry = await admin.fetch(
    `/crmTasks/${beyondFirstHundred!.id}/timeEntries`,
    json({
      startedAt: beyondStartedAt.toISOString(),
      endedAt: new Date(beyondStartedAt.getTime() + 9_000).toISOString(),
    }),
  );
  expect(beyondEntry.status).toBe(200);
  const expandedTotalsResponse = await admin.fetch(
    '/crmTasks/timeTotals',
    get(),
  );
  expect(expandedTotalsResponse.status).toBe(200);
  const expandedTotals = (await expandedTotalsResponse.json()) as {
    data: Array<{ taskId: string; totalSeconds: number }>;
  };
  expect(
    expandedTotals.data.find((total) => total.taskId === beyondFirstHundred!.id)
      ?.totalSeconds,
  ).toBe(9);

  const readerSet = await app.container
    .resolve(authorizationToken)
    .permissionSets.create({
      key: 'crm-task-time-reader',
      grants: [
        {
          resource: { type: 'composite', id: 'crm.tasks' },
          actions: [
            {
              action: 'view',
              policy: {
                type: 'composite',
                scopes: { tasks: 'allRecords' },
              },
            },
          ],
        },
      ],
    });
  expect(readerSet.key).toBe('crm-task-time-reader');
  await createUser(admin, 'tasktimereader', ['member', 'crm-task-time-reader']);
  const reader = await signIn(testApp, {
    username: 'tasktimereader',
    password: 'Task-time-test-123!',
  });

  const readerEntries = await reader.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    get(),
  );
  expect(readerEntries.status).toBeGreaterThanOrEqual(400);
  const readerTotals = await reader.fetch('/crmTasks/timeTotals', get());
  expect(readerTotals.status).toBeGreaterThanOrEqual(400);
  const deniedWrite = await reader.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    json({
      startedAt: startedAt.toISOString(),
      endedAt: new Date(startedAt.getTime() + 60_000).toISOString(),
    }),
  );
  expect(deniedWrite.status).toBeGreaterThanOrEqual(400);

  const trackerSet = await app.container
    .resolve(authorizationToken)
    .permissionSets.create({
      key: 'crm-task-time-tracker',
      grants: [
        {
          resource: { type: 'composite', id: 'crm.tasks' },
          actions: [
            {
              action: 'trackTime',
              policy: {
                type: 'composite',
                scopes: {
                  tasks: 'allRecords',
                  timeEntries: 'allRecords',
                },
              },
            },
          ],
        },
      ],
    });
  expect(trackerSet.key).toBe('crm-task-time-tracker');
  await createUser(admin, 'tasktimetracker', [
    'member',
    'crm-task-time-tracker',
  ]);
  const tracker = await signIn(testApp, {
    username: 'tasktimetracker',
    password: 'Task-time-test-123!',
  });
  const trackerEntries = await tracker.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    get(),
  );
  expect(trackerEntries.status).toBe(200);
  const trackerWrite = await tracker.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    json({
      startedAt: startedAt.toISOString(),
      endedAt: new Date(startedAt.getTime() + 60_000).toISOString(),
    }),
  );
  expect(trackerWrite.status).toBe(200);

  await createUser(admin, 'tasktimeoutsider', ['member']);
  const outsider = await signIn(testApp, {
    username: 'tasktimeoutsider',
    password: 'Task-time-test-123!',
  });
  const deniedRead = await outsider.fetch(
    `/crmTasks/${taskId}/timeEntries`,
    get(),
  );
  expect(deniedRead.status).toBeGreaterThanOrEqual(400);
});
