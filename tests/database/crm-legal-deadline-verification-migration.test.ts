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

describeMigration('202612170002_add_crm_legal_deadline_verification', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const deadlines = await expectCollection('crmLegalDeadlines').toExist();
    expect(Object.keys(deadlines.fields)).toEqual(
      expect.arrayContaining([
        'isCritical',
        'confirmedById',
        'confirmedAt',
        'confirmationOutcome',
        'confirmationNote',
      ]),
    );

    const caseId = randomUUID();
    await connection.query
      .insertInto('crmLegalCases')
      .values({
        id: caseId,
        caseNumber: `LEG/${randomUUID()}`,
        title: 'Contract dispute',
        ownerId: 'user-1',
      })
      .execute();

    // An existing-style row keeps working: the critical flag defaults to false
    // and the confirmation audit stays empty.
    const plainId = randomUUID();
    await connection.query
      .insertInto('crmLegalDeadlines')
      .values({
        id: plainId,
        title: 'Reply to the claim',
        type: 'court_procedural',
        dueAt: new Date('2027-01-15T09:00:00.000Z'),
        caseId,
        responsibleId: 'user-1',
        ownerId: 'user-1',
        createdAt: new Date(),
      })
      .execute();
    const plain = await connection.query
      .selectFrom('crmLegalDeadlines')
      .selectAll()
      .where('id', '=', plainId)
      .executeTakeFirstOrThrow();
    expect(plain.isCritical).toBe(false);
    expect(plain.confirmedById).toBeNull();
    expect(plain.confirmedAt).toBeNull();
    expect(plain.confirmationOutcome).toBeNull();

    // The four-eyes audit is stored on the deadline itself.
    const criticalId = randomUUID();
    await connection.query
      .insertInto('crmLegalDeadlines')
      .values({
        id: criticalId,
        title: 'Appeal deadline',
        type: 'court_procedural',
        dueAt: new Date('2027-01-20T09:00:00.000Z'),
        caseId,
        responsibleId: 'user-1',
        isCritical: true,
        confirmedById: 'user-2',
        confirmedAt: new Date('2027-01-10T08:00:00.000Z'),
        confirmationOutcome: 'confirmed',
        confirmationNote: 'Checked against the court letter',
        ownerId: 'user-1',
        createdAt: new Date(),
      })
      .execute();
    const critical = await connection.query
      .selectFrom('crmLegalDeadlines')
      .selectAll()
      .where('id', '=', criticalId)
      .executeTakeFirstOrThrow();
    expect(critical.isCritical).toBe(true);
    expect(critical.confirmedById).toBe('user-2');
    expect(critical.confirmationOutcome).toBe('confirmed');
    expect(critical.confirmationNote).toBe('Checked against the court letter');
  },
  down: async ({ expectCollection }) => {
    const deadlines = await expectCollection('crmLegalDeadlines').toExist();
    expect(Object.keys(deadlines.fields)).not.toContain('isCritical');
    expect(Object.keys(deadlines.fields)).not.toContain('confirmedById');
  },
});
