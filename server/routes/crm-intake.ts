import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import type { Application } from '@nocobase/app-server/application';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponse,
  apiBodyLimitMiddleware,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  describeRoute,
  getClientAddress,
} from '@nocobase/app-server/router';
import { databaseManagerToken } from '@nocobase/db';
import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';

import type { CrmIntakeConfig } from '../config/crm-intake.js';
import {
  CrmDomainError,
  crmIntakeToken,
  runExternalIntakeReceipt,
  SYSTEM_INTAKE_POLICIES,
  type CrmSystemContext,
} from '../providers/crm-intake.js';
import { crmIntakeOutboxToken } from '../providers/crm-intake-outbox.js';

/**
 * The signed external intake endpoint.
 *
 * It has no browser session and no API key: its only access boundary is the
 * HMAC signature over the exact raw body plus a bounded timestamp and a
 * durable per-event receipt. It reaches one fixed domain operation through a
 * narrow system policy, never generic collection CRUD.
 */

const SIGNATURE_HEADER = 'x-crm-signature';
const TIMESTAMP_HEADER = 'x-crm-timestamp';
const EVENT_HEADER = 'x-crm-event-id';
const SOURCE = 'website';

type IntakeEnv = {
  Variables: {
    crmIntakeRawBody: string;
  };
};

const eventIdPattern = /^[A-Za-z0-9._:-]{1,128}$/u;
const timestampPattern = /^\d{13}$/u;

const legalIntakeSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().min(1).max(64).optional(),
  companyName: z.string().trim().min(1).max(255).optional(),
  subject: z.string().trim().min(1).max(255),
  message: z.string().trim().min(1).max(5000),
  requestedOutcome: z.string().trim().min(1).max(1000).optional(),
});

const legalIntakeAck = z.object({ accepted: z.literal(true) });

function intakeError(
  status:
    'INVALID_ARGUMENT' | 'UNAUTHENTICATED' | 'ALREADY_EXISTS' | 'UNAVAILABLE',
  reason: string,
  message: string,
): ApiError {
  return new ApiError({ status, reason, domain: 'crm', message });
}

function verifySignature(
  config: CrmIntakeConfig,
): MiddlewareHandler<IntakeEnv> {
  return async (context, next) => {
    if (!config.hmacSecret) {
      throw intakeError(
        'UNAVAILABLE',
        'CRM_INTAKE_NOT_CONFIGURED',
        'The CRM intake signing secret is not configured.',
      );
    }
    const eventId = context.req.header(EVENT_HEADER)?.trim();
    const timestamp = context.req.header(TIMESTAMP_HEADER)?.trim();
    const signature = context.req.header(SIGNATURE_HEADER)?.trim();
    if (!eventId || !timestamp || !signature) {
      throw intakeError(
        'UNAUTHENTICATED',
        'CRM_INTAKE_SIGNATURE_REQUIRED',
        'A signed intake request needs its event, timestamp and signature headers.',
      );
    }
    if (!eventIdPattern.test(eventId)) {
      throw intakeError(
        'INVALID_ARGUMENT',
        'CRM_INTAKE_EVENT_ID_INVALID',
        'The intake event id has an invalid shape.',
      );
    }
    if (!timestampPattern.test(timestamp)) {
      throw intakeError(
        'UNAUTHENTICATED',
        'CRM_INTAKE_TIMESTAMP_INVALID',
        'The intake timestamp must be Unix milliseconds.',
      );
    }
    const issuedAt = Number(timestamp);
    if (
      Math.abs(Date.now() - issuedAt) >
      config.timestampWindowSeconds * 1000
    ) {
      throw intakeError(
        'UNAUTHENTICATED',
        'CRM_INTAKE_TIMESTAMP_OUT_OF_WINDOW',
        'The signed intake request is outside the accepted time window.',
      );
    }
    // Read the exact bytes once, before any JSON parsing, and sign those.
    const rawBody = await context.req.raw.clone().text();
    context.set('crmIntakeRawBody', rawBody);
    const expected = createHmac('sha256', config.hmacSecret)
      .update(`${timestamp}.${eventId}.${rawBody}`)
      .digest();
    const supplied = Buffer.from(signature.replace(/^sha256=/iu, ''), 'hex');
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      throw intakeError(
        'UNAUTHENTICATED',
        'CRM_INTAKE_SIGNATURE_INVALID',
        'The intake signature does not match the request.',
      );
    }
    await next();
  };
}

/**
 * Fixed-window limiter for the intake endpoint. It keys on the connection
 * address; an in-process request without a socket (tests, embedded hosts)
 * shares one bucket, so the refusal stays observable there. Counters are
 * per process, like the framework's API limiter; the durable receipt is what
 * protects against replay, not this.
 */
function intakeRateLimit(limit: {
  readonly max: number;
  readonly windowMs: number;
}): MiddlewareHandler {
  const buckets = new Map<string, { start: number; count: number }>();
  return async (context, next) => {
    const key = getClientAddress(context) ?? 'in-process';
    const now = Date.now();
    const current = buckets.get(key);
    const bucket =
      current && now - current.start < limit.windowMs
        ? current
        : { start: now, count: 0 };
    bucket.count += 1;
    buckets.set(key, bucket);
    if (buckets.size > 1000) {
      for (const [entryKey, entry] of buckets) {
        if (now - entry.start >= limit.windowMs) buckets.delete(entryKey);
      }
    }
    if (bucket.count > limit.max) {
      const retryAfter = Math.max(
        1,
        Math.ceil((bucket.start + limit.windowMs - now) / 1000),
      );
      context.header('Retry-After', String(retryAfter));
      throw new ApiError({
        status: 'RESOURCE_EXHAUSTED',
        reason: 'CRM_INTAKE_RATE_LIMITED',
        domain: 'crm',
        message: 'Too many intake requests. Retry after the window.',
      });
    }
    await next();
  };
}

export default defineApiRoutes((app: Application) => {
  const connection = app.container.resolve(databaseManagerToken).connection();
  const intake = app.container.resolve(crmIntakeToken);
  const outbox = app.container.resolve(crmIntakeOutboxToken);
  const config = app.config.get<CrmIntakeConfig>('crmIntake');
  if (!config) {
    throw new Error('The crmIntake configuration is not registered.');
  }

  const router = new Hono<IntakeEnv>();

  router.post(
    '/crm/intake/legal',
    describeRoute({
      tags: ['CRM intake'],
      summary: 'Receive a signed legal inquiry from the CRM website',
      operationId: 'receiveCrmLegalIntake',
      // No session or API key: the HMAC signature is the access boundary.
      security: [],
      responses: {
        '200': dataResponse(
          legalIntakeAck,
          'An identical retry of an already accepted event.',
        ),
        '201': dataResponse(legalIntakeAck, 'The inquiry was accepted.'),
        '400': apiErrorResponse(400),
        '401': apiErrorResponse(401),
        '409': apiErrorResponse(409),
        '429': apiErrorResponse(429),
        '503': apiErrorResponse(503),
        '500': apiErrorResponse(500),
      },
    }),
    intakeRateLimit({
      max: config.rateLimitMax,
      windowMs: config.rateLimitWindowMs,
    }),
    apiBodyLimitMiddleware(config.maxBodyBytes),
    verifySignature(config),
    apiValidator('json', legalIntakeSchema),
    async (context) => {
      const input = context.req.valid('json');
      const eventId = context.req.header(EVENT_HEADER) as string;
      const ownerId = config.ownerId;
      if (!ownerId) {
        throw intakeError(
          'UNAVAILABLE',
          'CRM_INTAKE_OWNER_NOT_CONFIGURED',
          'The CRM intake owner is not configured.',
        );
      }
      const rawBody = context.get('crmIntakeRawBody');
      const payloadHash = createHash('sha256').update(rawBody).digest('hex');
      const systemContext: CrmSystemContext = {
        kind: 'system',
        source: SOURCE,
        ownerId,
        policies: SYSTEM_INTAKE_POLICIES,
        deny: () =>
          intakeError(
            'INVALID_ARGUMENT',
            'CRM_INTAKE_REFERENCE_NOT_VISIBLE',
            'A referenced CRM record is not available to the intake.',
          ),
      };
      const receipt = await runExternalIntakeReceipt(
        {
          connection,
          source: SOURCE,
          eventId,
          payloadHash,
          receiptRetentionMs: config.receiptRetentionHours * 3_600_000,
          execute: async (tx) => {
            const result = await intake.createLegalIntake(
              tx,
              systemContext,
              input,
            );
            const effectId = await outbox.enqueue(tx, {
              source: SOURCE,
              eventId,
              kind: 'lead-owner-notification',
              payload: {
                leadId: result.leadId,
                ownerId,
                title: input.subject,
                source: SOURCE,
              },
            });
            return { effectId };
          },
        },
        (conflict) =>
          intakeError('ALREADY_EXISTS', conflict.reason, conflict.message),
      ).catch((error: unknown) => {
        // A business conflict is a 409 for the source to resolve, not a 500.
        if (error instanceof CrmDomainError) {
          throw intakeError('ALREADY_EXISTS', error.reason, error.message);
        }
        throw error;
      });
      // A retry also re-dispatches the effect: the worker is idempotent, and
      // the first attempt may have committed without reaching the executor.
      await outbox.dispatch(receipt.data.effectId);
      context.status(receipt.replayed ? 200 : 201);
      return context.json({ data: { accepted: true } });
    },
  );

  router.onError(apiErrorHandler);

  return new Hono().route('/', router);
});
