import { apiRateLimitMiddleware } from '@nocobase/app-server/router';
import type { MiddlewareHandler } from 'hono';

import type { GoogleCalendarSyncConfig } from '../config.js';

/**
 * Bounds the public webhook with the host's per-client fixed-window limiter.
 * The channel token check still decides whether an accepted request does work,
 * and the limiter is process-local like the rest of the API limits.
 */
export function webhookRateLimit(
  config: Pick<
    GoogleCalendarSyncConfig,
    'webhookRateLimitMax' | 'webhookRateLimitWindowMs'
  >,
): MiddlewareHandler {
  return apiRateLimitMiddleware({
    max: config.webhookRateLimitMax,
    windowMs: config.webhookRateLimitWindowMs,
  });
}
