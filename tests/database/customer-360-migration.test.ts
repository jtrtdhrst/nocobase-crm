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

describeMigration('202612170001_add_customer_360', {
  sources,
  up: async ({ connection, expectCollection }) => {
    const matters = await expectCollection('crmMatters').toExist();
    expect(Object.keys(matters.fields)).toEqual([
      'id',
      'companyId',
      'contactId',
      'title',
      'reference',
      'status',
      'description',
      'openedAt',
      'closedAt',
      'ownerId',
      'createdAt',
    ]);
    expect(matters.primaryKey).toEqual(['id']);
    await expectCollection('crmMatters').toHaveForeignKey(
      ['companyId'],
      'crmCompanies',
    );
    await expectCollection('crmMatters').toHaveForeignKey(
      ['contactId'],
      'crmContacts',
    );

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
    await connection.query
      .insertInto('crmCompanies')
      .values({ id: companyId, name: 'Acme', ownerId: 'user-1' })
      .execute();
    await connection.query
      .insertInto('crmMatters')
      .values({
        id: 'matter-1',
        companyId,
        title: 'Contract dispute',
        status: 'open',
        openedAt: now,
        ownerId: 'user-1',
        createdAt: now,
      })
      .execute();
    await connection.query
      .insertInto('crmNotes')
      .values({
        id: 'note-1',
        companyId,
        matterId: 'matter-1',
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
    await expectCollection('crmMatters').not.toExist();
  },
});
