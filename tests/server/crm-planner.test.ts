import { randomUUID } from 'node:crypto';

// @vitest-environment node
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
const headers = (key = idempotencyKey()) => ({
  'content-type': 'application/json',
  origin: 'http://localhost',
  ...(key ? { 'Idempotency-Key': key } : {}),
});
const post = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: headers(key),
  body: JSON.stringify(body),
});
const patch = (body: unknown) => ({
  method: 'PATCH',
  headers: headers(''),
  body: JSON.stringify(body),
});
const del = () => ({
  method: 'DELETE',
  headers: { origin: 'http://localhost' },
});
const get = () => ({
  method: 'GET',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

const range = () => {
  const from = new Date('2026-12-14T00:00:00.000Z');
  const to = new Date('2026-12-21T00:00:00.000Z');
  return `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(
    to.toISOString(),
  )}`;
};

async function createTask(
  session: Session,
  values: Record<string, unknown> = {},
  block?: { startAt: string; endAt: string },
): Promise<{
  task: { id: string };
  block: { id: string; version: number } | null;
}> {
  const response = await session.fetch(
    '/planner/tasks',
    post({
      subject: `Planner task ${randomUUID().slice(0, 8)}`,
      ...values,
      ...(block
        ? {
            block: {
              startAt: block.startAt,
              endAt: block.endAt,
              timezone: 'Europe/Warsaw',
            },
          }
        : {}),
    }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: {
      task: { id: string };
      block: { id: string; version: number } | null;
    };
  };
  return body.data;
}

async function board(session: Session): Promise<{
  tasks: Array<{ id: string; dueAt?: string | null; status?: string }>;
  blocks: Array<Record<string, unknown>>;
}> {
  const response = await session.fetch(`/planner/board?${range()}`, get());
  expect(response.status).toBe(200);
  return (
    (await response.json()) as {
      data: {
        tasks: Array<{ id: string }>;
        blocks: Array<Record<string, unknown>>;
      };
    }
  ).data;
}

async function createUser(
  admin: Session,
  username: string,
  roles: string[],
): Promise<void> {
  const response = await admin.fetch(
    '/users',
    post({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Planner-test-123!',
      roleScopes: { app: roles },
    }),
  );
  expect(response.status).toBe(201);
}

test('planner scheduling persists, versions, and removes only the block', async ({
  testApp,
}) => {
  const anonymousBoard = await testApp.request(`/planner/board?${range()}`);
  expect(anonymousBoard.status).toBe(401);
  const anonymousCreate = await testApp.request(
    '/planner/tasks',
    post({ subject: 'x' }),
  );
  expect(anonymousCreate.status).toBe(401);
  const anonymousMove = await testApp.request(
    '/planner/scheduleBlocks/unknown',
    patch({
      startAt: '2026-12-15T09:00:00.000Z',
      endAt: '2026-12-15T09:30:00.000Z',
      version: 1,
    }),
  );
  expect(anonymousMove.status).toBe(401);
  const anonymousDelete = await testApp.request(
    '/planner/scheduleBlocks/unknown',
    del(),
  );
  expect(anonymousDelete.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  // A backlog task without a slot, carrying a deadline and a status that
  // scheduling must never touch.
  const backlog = await createTask(admin, {
    priority: 'high',
    timeEstimateMinutes: 45,
  });
  expect(backlog.block).toBeNull();
  const dueAt = '2026-12-21T12:00:00.000Z';
  const planned = await admin.fetch(
    `/planner/tasks/${backlog.task.id}`,
    patch({ dueAt, status: 'in_progress' }),
  );
  expect(planned.status).toBe(200);
  const firstBoard = await board(admin);
  expect(firstBoard.tasks.some((task) => task.id === backlog.task.id)).toBe(
    true,
  );

  // DoD 1: dropping a backlog task on a slot persists a block whose duration follows the estimate.
  const startAt = '2026-12-15T09:00:00.000Z';
  const scheduled = await admin.fetch(
    '/planner/scheduleBlocks',
    post({
      taskId: backlog.task.id,
      startAt,
      endAt: '2026-12-15T09:45:00.000Z',
      timezone: 'Europe/Warsaw',
    }),
  );
  expect(scheduled.status).toBe(200);
  const scheduledBody = (await scheduled.json()) as {
    data: {
      block: { id: string; version: number; startAt: string };
      overlaps: unknown[];
    };
  };
  expect(scheduledBody.data.overlaps).toEqual([]);

  // DoD 2 and 3: move and resize persist both boundaries.
  const moved = await admin.fetch(
    `/planner/scheduleBlocks/${scheduledBody.data.block.id}`,
    patch({
      startAt: '2026-12-16T11:00:00.000Z',
      endAt: '2026-12-16T12:00:00.000Z',
      version: 1,
    }),
  );
  expect(moved.status).toBe(200);
  const movedBody = (await moved.json()) as {
    data: { block: { version: number } };
  };
  expect(movedBody.data.block.version).toBe(2);
  const resized = await admin.fetch(
    `/planner/scheduleBlocks/${scheduledBody.data.block.id}`,
    patch({ endAt: '2026-12-16T11:30:00.000Z', version: 2 }),
  );
  expect(resized.status).toBe(200);
  const reloaded = await board(admin);
  const block = reloaded.blocks.find(
    (row) => row.id === scheduledBody.data.block.id,
  );
  expect(block?.startAt).toBe('2026-12-16T11:00:00.000Z');
  expect(block?.endAt).toBe('2026-12-16T11:30:00.000Z');
  expect(block?.version).toBe(3);
  // DoD 8: scheduling, moving and resizing changed neither the deadline nor
  // the status of the task.
  const plannedTask = reloaded.tasks.find(
    (task) => task.id === backlog.task.id,
  );
  expect(plannedTask?.dueAt).toBe(dueAt);
  expect(plannedTask?.status).toBe('in_progress');

  // DoD 9: a stale version is a 409 and changes nothing.
  const stale = await admin.fetch(
    `/planner/scheduleBlocks/${scheduledBody.data.block.id}`,
    patch({
      startAt: '2026-12-17T09:00:00.000Z',
      endAt: '2026-12-17T10:00:00.000Z',
      version: 2,
    }),
  );
  expect(stale.status).toBe(409);
  const afterStale = await board(admin);
  expect(
    afterStale.blocks.find((row) => row.id === scheduledBody.data.block.id)
      ?.startAt,
  ).toBe('2026-12-16T11:00:00.000Z');

  // DoD 6: a second independent block on the same task.
  const second = await admin.fetch(
    '/planner/scheduleBlocks',
    post({
      taskId: backlog.task.id,
      startAt: '2026-12-18T13:00:00.000Z',
      endAt: '2026-12-18T13:30:00.000Z',
      timezone: 'Europe/Warsaw',
    }),
  );
  expect(second.status).toBe(200);
  const secondId = (
    (await second.json()) as { data: { block: { id: string } } }
  ).data.block.id;
  const secondMoved = await admin.fetch(
    `/planner/scheduleBlocks/${secondId}`,
    patch({
      startAt: '2026-12-18T14:00:00.000Z',
      endAt: '2026-12-18T14:30:00.000Z',
      version: 1,
    }),
  );
  expect(secondMoved.status).toBe(200);
  const both = await board(admin);
  expect(both.blocks.find((row) => row.id === secondId)?.startAt).toBe(
    '2026-12-18T14:00:00.000Z',
  );
  expect(
    both.blocks.find((row) => row.id === scheduledBody.data.block.id)?.startAt,
  ).toBe('2026-12-16T11:00:00.000Z');

  // DoD 7 and 8: deleting a block keeps the task, its deadline, status and time entries.
  const timeEntry = await admin.fetch(
    `/crmTasks/${backlog.task.id}/timeEntries`,
    post({
      startedAt: '2026-12-15T08:00:00.000Z',
      endedAt: '2026-12-15T08:10:00.000Z',
      note: 'kept after deleting the block',
    }),
  );
  expect(timeEntry.status).toBe(200);
  const deleted = await admin.fetch(
    `/planner/scheduleBlocks/${scheduledBody.data.block.id}`,
    del(),
  );
  expect(deleted.status).toBe(200);
  const entriesAfter = await admin.fetch(
    `/crmTasks/${backlog.task.id}/timeEntries`,
    get(),
  );
  expect(entriesAfter.status).toBe(200);
  const entries = (await entriesAfter.json()) as {
    data: { entries: Array<{ note?: string }>; totalSeconds: number };
  };
  expect(entries.data.totalSeconds).toBe(600);
  expect(entries.data.entries[0].note).toBe('kept after deleting the block');
  const remaining = await board(admin);
  expect(
    remaining.blocks.some((row) => row.id === scheduledBody.data.block.id),
  ).toBe(false);
  expect(remaining.tasks.some((task) => task.id === backlog.task.id)).toBe(
    true,
  );
  // Dozens of sequential authenticated requests against a real application
  // exceed the default 30 s budget; the assertions above still bound it.
}, 120_000);

test('planner blocks are private per user and need the schedule grant', async ({
  app,
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const scheduled = await createTask(
    admin,
    {},
    {
      startAt: '2026-12-15T09:00:00.000Z',
      endAt: '2026-12-15T10:00:00.000Z',
    },
  );
  const blockId = scheduled.block!.id;

  // A member without any CRM grant can neither read the board nor touch the block.
  await createUser(admin, 'plannerplain', ['member']);
  const plain = await signIn(testApp, {
    username: 'plannerplain',
    password: 'Planner-test-123!',
  });
  const plainBoard = await plain.fetch(`/planner/board?${range()}`, get());
  expect(plainBoard.status).toBeGreaterThanOrEqual(400);
  const plainOptions = await plain.fetch('/planner/options', get());
  expect(plainOptions.status).toBeGreaterThanOrEqual(400);
  const plainPatch = await plain.fetch(
    `/planner/scheduleBlocks/${blockId}`,
    patch({
      startAt: '2026-12-15T11:00:00.000Z',
      endAt: '2026-12-15T12:00:00.000Z',
      version: 1,
    }),
  );
  expect(plainPatch.status).toBeGreaterThanOrEqual(400);
  const plainDelete = await plain.fetch(
    `/planner/scheduleBlocks/${blockId}`,
    del(),
  );
  expect(plainDelete.status).toBeGreaterThanOrEqual(400);
  const plainCreate = await plain.fetch(
    '/planner/scheduleBlocks',
    post({
      taskId: scheduled.task.id,
      startAt: '2026-12-15T09:00:00.000Z',
      endAt: '2026-12-15T09:30:00.000Z',
      timezone: 'Europe/Warsaw',
    }),
  );
  expect(plainCreate.status).toBeGreaterThanOrEqual(400);

  // A granted planner sees the tasks but never another user's blocks.
  const plannerSet = await app.container
    .resolve(authorizationToken)
    .permissionSets.create({
      key: 'crm-planner',
      grants: [
        {
          resource: { type: 'composite', id: 'crm.tasks' },
          actions: [
            {
              action: 'view',
              policy: { type: 'composite', scopes: { tasks: 'allRecords' } },
            },
            {
              action: 'schedule',
              policy: {
                type: 'composite',
                scopes: {
                  tasks: 'allRecords',
                  scheduleBlocks: 'allRecords',
                  companies: 'allRecords',
                  contacts: 'allRecords',
                  opportunities: 'allRecords',
                },
              },
            },
            {
              // Deliberately narrower than the schedule scope: the task in
              // this test belongs to the admin.
              action: 'edit',
              policy: { type: 'composite', scopes: { tasks: 'recordsIOwn' } },
            },
          ],
        },
      ],
    });
  expect(plannerSet.key).toBe('crm-planner');
  await createUser(admin, 'planneruser', ['member', 'crm-planner']);
  const planner = await signIn(testApp, {
    username: 'planneruser',
    password: 'Planner-test-123!',
  });
  const plannerBoard = await board(planner);
  expect(plannerBoard.tasks.some((task) => task.id === scheduled.task.id)).toBe(
    true,
  );
  expect(plannerBoard.blocks).toEqual([]);

  // The create dialog's pickers come from the same schedule grant.
  const plannerOptions = await planner.fetch('/planner/options', get());
  expect(plannerOptions.status).toBe(200);
  const plannerOptionsBody = (await plannerOptions.json()) as {
    data: {
      companies: unknown[];
      opportunities: unknown[];
      contacts: unknown[];
    };
  };
  expect(Array.isArray(plannerOptionsBody.data.companies)).toBe(true);
  expect(Array.isArray(plannerOptionsBody.data.opportunities)).toBe(true);
  expect(Array.isArray(plannerOptionsBody.data.contacts)).toBe(true);

  const foreignPatch = await planner.fetch(
    `/planner/scheduleBlocks/${blockId}`,
    patch({
      startAt: '2026-12-15T11:00:00.000Z',
      endAt: '2026-12-15T12:00:00.000Z',
      version: 1,
    }),
  );
  expect(foreignPatch.status).toBe(404);
  const foreignDelete = await planner.fetch(
    `/planner/scheduleBlocks/${blockId}`,
    del(),
  );
  expect(foreignDelete.status).toBe(404);

  // Their own block works and stays invisible to the admin's private board list.
  const own = await planner.fetch(
    '/planner/scheduleBlocks',
    post({
      taskId: scheduled.task.id,
      startAt: '2026-12-15T09:00:00.000Z',
      endAt: '2026-12-15T09:30:00.000Z',
      timezone: 'Europe/Warsaw',
    }),
  );
  expect(own.status).toBe(200);
  const ownBoard = await board(planner);
  expect(ownBoard.blocks).toHaveLength(1);
  const adminBoard = await board(admin);
  expect(adminBoard.blocks.map((row) => row.id)).not.toContain(
    (ownBoard.blocks[0] as { id: string }).id,
  );

  // A planning field alone is the schedule grant.
  const priorityEdit = await planner.fetch(
    `/planner/tasks/${scheduled.task.id}`,
    patch({ priority: 'high' }),
  );
  expect(priorityEdit.status).toBe(200);
  // The edit grant is scoped to the user's own records, so a mixed request
  // touching this admin-owned task is refused even though the schedule grant
  // sees every task; the schedule scope never widens the edit scope.
  const mixedEdit = await planner.fetch(
    `/planner/tasks/${scheduled.task.id}`,
    patch({ priority: 'low', status: 'in_progress' }),
  );
  expect(mixedEdit.status).toBe(403);
  const statusEdit = await planner.fetch(
    `/planner/tasks/${scheduled.task.id}`,
    patch({ status: 'done' }),
  );
  expect(statusEdit.status).toBe(404);
});

test('a completed task keeps its blocks as history but takes no new ones', async ({
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const scheduled = await createTask(
    admin,
    {},
    {
      startAt: '2026-12-15T09:00:00.000Z',
      endAt: '2026-12-15T10:00:00.000Z',
    },
  );
  const completed = await admin.fetch(
    `/planner/tasks/${scheduled.task.id}`,
    patch({ status: 'done' }),
  );
  expect(completed.status).toBe(200);

  // The lifecycle policy: no new planned work on a finished task.
  const refused = await admin.fetch(
    '/planner/scheduleBlocks',
    post({
      taskId: scheduled.task.id,
      startAt: '2026-12-16T09:00:00.000Z',
      endAt: '2026-12-16T09:30:00.000Z',
      timezone: 'Europe/Warsaw',
    }),
  );
  expect(refused.status).toBe(400);
  expect(
    ((await refused.json()) as { error: { reason: string } }).error.reason,
  ).toBe('CRM_TASK_NOT_SCHEDULABLE');

  // Moving or resizing an existing block is refused the same way.
  const moved = await admin.fetch(
    `/planner/scheduleBlocks/${scheduled.block!.id}`,
    patch({
      startAt: '2026-12-16T09:00:00.000Z',
      endAt: '2026-12-16T10:00:00.000Z',
      version: 1,
    }),
  );
  expect(moved.status).toBe(400);
  expect(
    ((await moved.json()) as { error: { reason: string } }).error.reason,
  ).toBe('CRM_TASK_NOT_SCHEDULABLE');

  // A cancelled task follows the same policy.
  const cancellable = await createTask(
    admin,
    {},
    {
      startAt: '2026-12-17T09:00:00.000Z',
      endAt: '2026-12-17T10:00:00.000Z',
    },
  );
  const cancelled = await admin.fetch(
    `/planner/tasks/${cancellable.task.id}`,
    patch({ status: 'cancelled' }),
  );
  expect(cancelled.status).toBe(200);
  const cancelledResize = await admin.fetch(
    `/planner/scheduleBlocks/${cancellable.block!.id}`,
    patch({ endAt: '2026-12-17T10:30:00.000Z', version: 1 }),
  );
  expect(cancelledResize.status).toBe(400);
  expect(
    ((await cancelledResize.json()) as { error: { reason: string } }).error
      .reason,
  ).toBe('CRM_TASK_NOT_SCHEDULABLE');

  // The existing blocks stay visible as history and can still be removed.
  const listed = await board(admin);
  expect(listed.blocks.some((row) => row.id === scheduled.block?.id)).toBe(
    true,
  );
  expect(listed.blocks.some((row) => row.id === cancellable.block?.id)).toBe(
    true,
  );
  const removed = await admin.fetch(
    `/planner/scheduleBlocks/${scheduled.block!.id}`,
    del(),
  );
  expect(removed.status).toBe(200);
});
