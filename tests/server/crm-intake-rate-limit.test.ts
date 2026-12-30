// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import { createStandaloneServer } from '../../server/standalone.js';

// A separate application so the fixed-window counter starts empty and the
// refusal is observable through the real route.
const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
    crmIntake: {
      hmacSecret: 'test-intake-secret-at-least-32-characters',
      ownerId: 'intake-owner',
      rateLimitMax: 2,
      rateLimitWindowMs: 60_000,
    },
  },
});

test('the intake route refuses requests over its rate limit before verifying them', async ({
  testApp,
}) => {
  const request = () =>
    testApp.request('/crm/intake/legal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
  // Unsigned requests still count: the limiter runs before the signature check.
  expect((await request()).status).toBe(401);
  expect((await request()).status).toBe(401);
  const limited = await request();
  expect(limited.status).toBe(429);
  expect(limited.headers.get('retry-after')).toBeTruthy();
  const body = (await limited.json()) as { error: { reason: string } };
  expect(body.error.reason).toBe('CRM_INTAKE_RATE_LIMITED');
});
