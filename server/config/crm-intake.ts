import {
  defineAppConfig,
  envInteger,
  envString,
  type AppConfigFactory,
} from '@nocobase/app-server/config';

/**
 * The shared CRM intake boundary. The HMAC secret and the owner of
 * system-created leads are deployment values; the limits have safe defaults
 * that a deployment may tighten. Nothing here is published to the browser.
 */
export interface CrmIntakeConfig {
  /** Shared secret the external source signs requests with. Never sent to a browser. */
  readonly hmacSecret?: string | null;
  /** The CRM user who owns leads created without a signed-in user. Never SYSTEM_ACTOR. */
  readonly ownerId?: string | null;
  /** How old a signed timestamp may be, in seconds. */
  readonly timestampWindowSeconds: number;
  /** The largest intake body accepted, in bytes. */
  readonly maxBodyBytes: number;
  /** Requests one client address may make per rate-limit window. */
  readonly rateLimitMax: number;
  /** The rate-limit window, in milliseconds. */
  readonly rateLimitWindowMs: number;
  /** How long an intake receipt is kept for a retry of the same event, in hours. */
  readonly receiptRetentionHours: number;
  /** Attempts an outbox delivery gets before it stays failed for an operator. */
  readonly outboxMaxAttempts: number;
}

const crmIntake: AppConfigFactory<CrmIntakeConfig> = defineAppConfig({
  env: {
    CRM_INTAKE_HMAC_SECRET: envString('hmacSecret', {
      description: 'Shared HMAC-SHA256 secret for signed CRM intake requests.',
      secret: true,
      required: false,
    }),
    CRM_INTAKE_OWNER_ID: envString('ownerId', {
      description:
        'CRM user id owning leads created by a trusted system source.',
      required: false,
    }),
    CRM_INTAKE_TIMESTAMP_WINDOW_SECONDS: envInteger('timestampWindowSeconds', {
      description: 'Accepted age of a signed intake timestamp, in seconds.',
      required: false,
    }),
    CRM_INTAKE_MAX_BODY_BYTES: envInteger('maxBodyBytes', {
      description: 'Largest accepted intake request body, in bytes.',
      required: false,
    }),
    CRM_INTAKE_RATE_LIMIT_MAX: envInteger('rateLimitMax', {
      description: 'Intake requests one client address may make per window.',
      required: false,
    }),
    CRM_INTAKE_RATE_LIMIT_WINDOW_MS: envInteger('rateLimitWindowMs', {
      description: 'Intake rate-limit window, in milliseconds.',
      required: false,
    }),
    CRM_INTAKE_RECEIPT_RETENTION_HOURS: envInteger('receiptRetentionHours', {
      description:
        'How long an intake receipt answers a repeated event, in hours.',
      required: false,
    }),
    CRM_INTAKE_OUTBOX_MAX_ATTEMPTS: envInteger('outboxMaxAttempts', {
      description: 'Delivery attempts for one intake outbox entry.',
      required: false,
    }),
  },
  defaults: {
    hmacSecret: null,
    ownerId: null,
    timestampWindowSeconds: 300,
    maxBodyBytes: 32 * 1024,
    rateLimitMax: 30,
    rateLimitWindowMs: 60_000,
    receiptRetentionHours: 7 * 24,
    outboxMaxAttempts: 10,
  },
  secret: ['hmacSecret'],
  validate(value, context) {
    const secret = String(value.hmacSecret ?? '');
    if (secret && secret.length < 32) {
      context.error('hmacSecret', 'must be at least 32 characters when set.');
    }
    if (
      !Number.isInteger(value.timestampWindowSeconds) ||
      value.timestampWindowSeconds < 30 ||
      value.timestampWindowSeconds > 900
    ) {
      context.error('timestampWindowSeconds', 'must be between 30 and 900.');
    }
    if (
      !Number.isInteger(value.maxBodyBytes) ||
      value.maxBodyBytes < 1024 ||
      value.maxBodyBytes > 1024 * 1024
    ) {
      context.error('maxBodyBytes', 'must be between 1024 and 1048576.');
    }
    if (
      !Number.isInteger(value.rateLimitMax) ||
      value.rateLimitMax < 1 ||
      value.rateLimitMax > 10_000
    ) {
      context.error('rateLimitMax', 'must be between 1 and 10000.');
    }
    if (
      !Number.isInteger(value.rateLimitWindowMs) ||
      value.rateLimitWindowMs < 1_000 ||
      value.rateLimitWindowMs > 86_400_000
    ) {
      context.error('rateLimitWindowMs', 'must be between 1000 and 86400000.');
    }
    if (
      !Number.isInteger(value.receiptRetentionHours) ||
      value.receiptRetentionHours < 1 ||
      value.receiptRetentionHours > 720
    ) {
      context.error('receiptRetentionHours', 'must be between 1 and 720.');
    }
    if (
      !Number.isInteger(value.outboxMaxAttempts) ||
      value.outboxMaxAttempts < 1 ||
      value.outboxMaxAttempts > 100
    ) {
      context.error('outboxMaxAttempts', 'must be between 1 and 100.');
    }
  },
});

export default crmIntake;
