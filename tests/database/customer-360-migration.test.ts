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

describeMigration('202612170002_add_customer_360', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const notes = await expectCollection('crmNotes').toExist();
    expect(Object.keys(notes.fields)).toEqual([
      'id',
      'companyId',
      'contactId',
      'opportunityId',
      'leadId',
      'matterId',
      'kind',
      'title',
      'body',
      'direction',
      'address',
      'occurredAt',
      'ownerId',
      'createdAt',
    ]);
    await expectCollection('crmNotes').toHaveField('kind', {
      nullable: false,
    });
    await expectCollection('crmNotes').toHaveForeignKey(
      ['matterId'],
      'crmMatters',
    );

    const attachments = await expectCollection('crmAttachments').toExist();
    expect(Object.keys(attachments.fields)).toEqual([
      'id',
      'disk',
      'key',
      'filename',
      'ext',
      'mimeType',
      'size',
      'createdAt',
      'updatedAt',
      'companyId',
      'contactId',
      'ownerId',
    ]);
    expect(attachments.primaryKey).toEqual(['id']);

    const now = new Date();
    const companyId = randomUUID();
    // The matters table belongs to another migration and survives this one's
    // rollback, so its row is unique per application.
    const matterId = randomUUID();
    await connection.query
      .insertInto('crmCompanies')
      .values({ id: companyId, name: 'Acme', ownerId: 'user-1' })
      .execute();
    await connection.query
      .insertInto('crmMatters')
      .values({
        id: matterId,
        matterNumber: `MAT-${matterId.slice(0, 8)}`,
        title: 'Contract dispute',
        status: 'open',
        clientCompanyId: companyId,
        openedAt: now,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmNotes')
      .values({
        id: 'note-1',
        companyId,
        matterId,
        kind: 'decision',
        title: 'Settle',
        occurredAt: now,
        ownerId: 'user-1',
        createdAt: now,
      })
      .execute();

    // A note cannot point at a matter that does not exist.
    await expect(
      connection.query
        .insertInto('crmNotes')
        .values({
          id: 'note-orphan',
          matterId: 'matter-missing',
          kind: 'note',
          title: 'Orphan',
          occurredAt: now,
          ownerId: 'user-1',
          createdAt: now,
        })
        .execute(),
    ).rejects.toThrow();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmAttachments').not.toExist();
    await expectCollection('crmNotes').not.toExist();
    // The matters belong to their own module and its migration.
    await expectCollection('crmMatters').toExist();
  },
});
