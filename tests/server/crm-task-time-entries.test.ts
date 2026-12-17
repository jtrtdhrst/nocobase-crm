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

test('does not expose task time tracking endpoints to the sales CRM', async ({
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const taskResponse = await admin.fetch('/crmTasks/create', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
    },
    body: JSON.stringify({ subject: 'Time tracking retired' }),
  });
  expect(taskResponse.status).toBe(200);
  const taskBody = (await taskResponse.json()) as {
    data: { id?: string; record?: { id: string } };
  };
  const taskId = taskBody.data.record?.id ?? taskBody.data.id;
  expect(taskId).toBeTruthy();

  const totals = await admin.fetch('/crmTasks/timeTotals', {
    method: 'GET',
    headers: { origin: 'http://localhost' },
  });
  expect(totals.status).toBe(404);

  const entries = await admin.fetch(`/crmTasks/${taskId}/timeEntries`, {
    method: 'GET',
    headers: { origin: 'http://localhost' },
  });
  expect(entries.status).toBe(404);

  const write = await admin.fetch(`/crmTasks/${taskId}/timeEntries`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'Idempotency-Key': `${Date.now()}.00000000-0000-4000-8000-000000000001`,
    },
    body: JSON.stringify({
      startedAt: '2026-12-17T09:00:00.000Z',
      endedAt: '2026-12-17T10:00:00.000Z',
    }),
  });
  expect(write.status).toBe(404);
});
