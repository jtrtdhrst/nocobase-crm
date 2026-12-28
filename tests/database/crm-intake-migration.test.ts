import path from 'node:path';
import type { MigrationSource } from '@nocobase/db';
import { describeMigration } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

const sources: readonly MigrationSource[] = [
  {
    packageName: 'crm-test',
    directory: path.resolve(
      import.meta.dirname,
      '../../database/main/migrations',
    ),
  },
];

const now = new Date();

describeMigration('202612190001_create_crm_intake', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const receipts = await expectCollection('crmIntakeReceipts').toExist();
    expect(Object.keys(receipts.fields)).toEqual([
      'id',
      'source',
      'eventId',
      'payloadHash',
      'status',
      'result',
      'createdAt',
      'updatedAt',
      'expiresAt',
    ]);
    expect(receipts.primaryKey).toEqual(['id']);

    const outbox = await expectCollection('crmIntakeOutbox').toExist();
    expect(Object.keys(outbox.fields)).toEqual([
      'id',
      'source',
      'eventId',
      'kind',
      'payload',
      'status',
      'attempts',
      'maxAttempts',
      'error',
      'createdAt',
      'updatedAt',
      'processedAt',
    ]);

    await connection.query
      .insertInto('crmIntakeReceipts')
      .values({
        id: 'receipt-1',
        source: 'website',
        eventId: 'event-1',
        payloadHash: 'a'.repeat(64),
        status: 'succeeded',
        createdAt: now,
        updatedAt: now,
        expiresAt: now,
      })
      .execute();
    await expect(
      connection.query
        .insertInto('crmIntakeReceipts')
        .values({
          id: 'receipt-2',
          source: 'website',
          eventId: 'event-1',
          payloadHash: 'b'.repeat(64),
          status: 'succeeded',
          createdAt: now,
          updatedAt: now,
          expiresAt: now,
        })
        .execute(),
    ).rejects.toThrow();

    await connection.query
      .insertInto('crmIntakeOutbox')
      .values({
        id: 'outbox-1',
        source: 'website',
        eventId: 'event-1',
        kind: 'lead-owner-notification',
        payload: JSON.stringify({ leadId: 'lead-1' }),
        status: 'pending',
        attempts: 0,
        maxAttempts: 10,
        createdAt: now,
        updatedAt: now,
      })
      .execute();
    await expect(
      connection.query
        .insertInto('crmIntakeOutbox')
        .values({
          id: 'outbox-2',
          source: 'website',
          eventId: 'event-1',
          kind: 'lead-owner-notification',
          payload: JSON.stringify({ leadId: 'lead-1' }),
          status: 'pending',
          attempts: 0,
          maxAttempts: 10,
          createdAt: now,
          updatedAt: now,
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmIntakeOutbox').not.toExist();
    await expectCollection('crmIntakeReceipts').not.toExist();
    await expectCollection('lifecycleEffectRuns').toExist();
    await expectCollection('lifecycleTransitions').toExist();
  },
});
