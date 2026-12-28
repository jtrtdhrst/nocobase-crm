import { randomUUID } from 'node:crypto';

import {
  RepositoryError,
  type DatabaseConnection,
  type DatabaseManager,
} from '@nocobase/db';
import { Job, type JobClass } from '@nocobase/jobs';
import { createServiceToken } from '@nocobase/service-provider';

import { databaseString } from './crm-intake.js';

/**
 * Durable intake effects.
 *
 * A required effect (today: telling the intake owner about a new lead) is
 * written as a pending row in the same transaction as the business records.
 * The HTTP request only dispatches a job after the commit; a failed dispatch,
 * a crashed worker or a throwing delivery leaves the row pending for the
 * scheduled sweep, and the job executor retries the delivery. The payload is
 * plain JSON: ids and small metadata, never a request, transaction or record
 * instance.
 */

export const crmIntakeOutboxToken = createServiceToken<CrmIntakeOutbox>(
  'app/crm-intake-outbox',
);

export interface CrmIntakeOutboxPayload {
  readonly leadId: string;
  readonly ownerId: string;
  readonly title: string;
  readonly source: string;
}

export interface CrmIntakeOutboxEntry {
  readonly id: string;
  readonly source: string;
  readonly eventId: string;
  readonly kind: string;
  readonly payload: CrmIntakeOutboxPayload;
  readonly status: string;
  readonly attempts: number;
  readonly maxAttempts: number;
}

export type CrmIntakeDeliver = (entry: CrmIntakeOutboxEntry) => Promise<void>;

export interface CrmIntakeOutboxOptions {
  readonly database: DatabaseManager;
  readonly deliver: CrmIntakeDeliver;
  readonly maxAttempts: number;
  readonly logger?: {
    warn(details: unknown, message: string): void;
    error(details: unknown, message: string): void;
  };
}

export interface EnqueueIntakeEffectInput {
  readonly source: string;
  readonly eventId: string;
  readonly kind: string;
  readonly payload: CrmIntakeOutboxPayload;
}

export interface CrmIntakeOutbox {
  /** Writes the pending effect in the caller's transaction. Returns its id. */
  enqueue(
    tx: DatabaseConnection,
    input: EnqueueIntakeEffectInput,
  ): Promise<string>;
  /** Runs one entry; safe to call twice. Throws when delivery must be retried. */
  process(id: string): Promise<'delivered' | 'skipped'>;
  /** Installs the job dispatcher once the executor is available. */
  useDispatcher(dispatch: (id: string) => Promise<void>): void;
  /** Best-effort post-commit dispatch; a failure leaves the sweep to recover it. */
  dispatch(id: string): Promise<void>;
  /** Pending or abandoned ids, oldest first, for the scheduled sweep. */
  listDispatchable(limit?: number): Promise<string[]>;
}

const OUTBOX = 'crmIntakeOutbox';
const STALE_CLAIM_MS = 5 * 60 * 1000;

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2000);
}

export function createCrmIntakeOutbox(
  options: CrmIntakeOutboxOptions,
): CrmIntakeOutbox {
  let dispatchJob: ((id: string) => Promise<void>) | undefined;

  const repository = () => options.database.repository(OUTBOX);

  return {
    async enqueue(tx, input) {
      const id = randomUUID();
      const now = new Date();
      await tx.repository(OUTBOX).createOne({
        values: {
          id,
          source: input.source,
          eventId: input.eventId,
          kind: input.kind,
          payload: input.payload as never,
          status: 'pending',
          attempts: 0,
          maxAttempts: options.maxAttempts,
          createdAt: now,
          updatedAt: now,
        },
        select: (select) => select.fields('id'),
      });
      return id;
    },

    async process(id) {
      const row = await repository().findOne({ filter: { id } });
      if (!row || row.status === 'delivered' || row.status === 'failed') {
        return 'skipped';
      }
      if (row.status !== 'pending') {
        // A live worker owns it; a stale claim is recovered by the sweep.
        return 'skipped';
      }
      try {
        await repository().updateOne({
          filter: { id, status: 'pending' },
          values: { status: 'processing', updatedAt: new Date() },
        });
      } catch (error) {
        if (
          error instanceof RepositoryError &&
          error.code === 'RECORD_NOT_FOUND'
        ) {
          return 'skipped';
        }
        throw error;
      }
      const entry: CrmIntakeOutboxEntry = {
        id,
        source: databaseString(row.source, 'crmIntakeOutbox.source'),
        eventId: databaseString(row.eventId, 'crmIntakeOutbox.eventId'),
        kind: databaseString(row.kind, 'crmIntakeOutbox.kind'),
        payload: row.payload as unknown as CrmIntakeOutboxPayload,
        status: String(row.status),
        attempts: Number(row.attempts ?? 0),
        maxAttempts: Number(row.maxAttempts ?? options.maxAttempts),
      };
      const attempts = entry.attempts + 1;
      try {
        await options.deliver(entry);
      } catch (error) {
        const failed = attempts >= entry.maxAttempts;
        await repository().updateOne({
          filter: { id },
          values: {
            status: failed ? 'failed' : 'pending',
            attempts,
            error: messageOf(error),
            updatedAt: new Date(),
          },
        });
        options.logger?.warn(
          { outboxId: id, attempts, failed },
          'CRM intake delivery failed',
        );
        throw error;
      }
      await repository().updateOne({
        filter: { id },
        values: {
          status: 'delivered',
          attempts,
          error: null,
          processedAt: new Date(),
          updatedAt: new Date(),
        },
      });
      return 'delivered';
    },

    useDispatcher(dispatch) {
      dispatchJob = dispatch;
    },

    async dispatch(id) {
      if (!dispatchJob) return;
      try {
        await dispatchJob(id);
      } catch (error) {
        options.logger?.warn(
          { outboxId: id, error: messageOf(error) },
          'CRM intake effect dispatch failed; the sweep will retry it',
        );
      }
    },

    async listDispatchable(limit = 50) {
      const staleBefore = new Date(Date.now() - STALE_CLAIM_MS);
      const rows = await repository().findMany({
        filter: (filter) =>
          filter.or([
            filter.string('status').eq('pending'),
            filter.and([
              filter.string('status').eq('processing'),
              filter.date('updatedAt').before(staleBefore),
            ]),
          ]),
        sort: (sort) => sort.field('createdAt').asc(),
        limit,
        select: (select) => select.fields('id', 'status'),
      });
      const ids: string[] = [];
      for (const row of rows) {
        const id = databaseString(row.id, 'crmIntakeOutbox.id');
        if (row.status === 'processing') {
          // Give a crashed worker's claim back before dispatching it.
          try {
            await repository().updateOne({
              filter: { id, status: 'processing' },
              values: { status: 'pending', updatedAt: new Date() },
            });
          } catch (error) {
            if (
              error instanceof RepositoryError &&
              error.code === 'RECORD_NOT_FOUND'
            ) {
              continue;
            }
            throw error;
          }
        }
        ids.push(id);
      }
      return ids;
    },
  };
}

/**
 * The job that delivers one outbox entry. Its payload is strict JSON, so a
 * persisted job can be replayed by any process that registered the class.
 */
export function createCrmIntakeOutboxJob(
  outbox: CrmIntakeOutbox,
): JobClass<{ outboxId: string }> {
  return class CrmIntakeOutboxJob extends Job<{ outboxId: string }> {
    static readonly jobName = 'nocobase-crm/intake-outbox';

    async execute(): Promise<void> {
      await outbox.process(this.payload.outboxId);
    }
  };
}
