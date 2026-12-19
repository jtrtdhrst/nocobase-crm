import { Hono } from 'hono';
import { expect, test } from 'vitest';

import { webhookRateLimit } from '../../server/routes/webhook-rate-limit.js';

interface Bindings {
  incoming: { socket: { remoteAddress: string } };
}

const client = (remoteAddress: string): Bindings => ({
  incoming: { socket: { remoteAddress } },
});

test('the webhook limiter refuses one client over its window and spares others', async () => {
  const app = new Hono<{ Bindings: Bindings }>();
  app.post(
    '/webhook',
    webhookRateLimit({
      webhookRateLimitMax: 2,
      webhookRateLimitWindowMs: 60_000,
    }),
    (context) => context.json({ accepted: true }),
  );
  const send = (remoteAddress: string) =>
    app.request('/webhook', { method: 'POST' }, client(remoteAddress));

  expect((await send('203.0.113.7')).status).toBe(200);
  expect((await send('203.0.113.7')).status).toBe(200);
  const refused = await send('203.0.113.7');
  expect(refused.status).toBe(429);
  expect(refused.headers.get('retry-after')).toBeTruthy();
  // A different client has its own window.
  expect((await send('203.0.113.8')).status).toBe(200);
});
