import path from 'node:path';
import { randomUUID } from 'node:crypto';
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

describeMigration('202612170001_create_crm_legal_deadlines', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const cases = await expectCollection('crmLegalCases').toExist();
    expect(cases.primaryKey).toEqual(['id']);
    expect(Object.keys(cases.fields)).toEqual([
      'id',
      'caseNumber',
      'title',
      'status',
      'ownerId',
    ]);

    const deadlines = await expectCollection('crmLegalDeadlines').toExist();
    expect(deadlines.primaryKey).toEqual(['id']);
    expect(Object.keys(deadlines.fields)).toEqual([
      'id',
      'title',
      'type',
      'dueAt',
      'caseId',
      'source',
      'calculationBasis',
      'responsibleId',
      'verificationStatus',
      'fulfillmentStatus',
      'notes',
      'ownerId',
      'createdAt',
    ]);

    const caseId = randomUUID();
    await connection.query
      .insertInto('crmLegalCases')
      .values({
        id: caseId,
        caseNumber: 'LEG/2026/1',
        title: 'Contract dispute',
        ownerId: 'user-1',
      })
      .execute();

    await expect(
      connection.query
        .insertInto('crmLegalCases')
        .values({
          id: randomUUID(),
          caseNumber: 'LEG/2026/1',
          title: 'Duplicate number',
          ownerId: 'user-1',
        })
        .execute(),
    ).rejects.toThrow();

    await connection.query
      .insertInto('crmLegalDeadlines')
      .values({
        id: 'deadline-1',
        title: 'Reply to the claim',
        type: 'court_procedural',
        dueAt: new Date('2027-01-15T09:00:00.000Z'),
        caseId,
        responsibleId: 'user-1',
        ownerId: 'user-1',
        createdAt: new Date(),
      })
      .execute();

    await expect(
      connection.query
        .insertInto('crmLegalDeadlines')
        .values({
          id: 'deadline-orphan',
          title: 'Orphan deadline',
          type: 'contractual',
          dueAt: new Date('2027-02-01T09:00:00.000Z'),
          caseId: 'missing-case',
          responsibleId: 'user-1',
          ownerId: 'user-1',
          createdAt: new Date(),
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmLegalDeadlines').not.toExist();
    await expectCollection('crmLegalCases').not.toExist();
  },
});
