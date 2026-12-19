import { randomUUID } from 'node:crypto';
import {
  defineMigration,
  type MigrationContext,
  type MigrationDefinition,
} from '@nocobase/db';

type RawClient = {
  raw<T = unknown>(sql: string, bindings?: unknown[]): Promise<T>;
};

/**
 * SQLite rebuilds a table to drop a column, and the rebuild drops the old
 * table. With foreign keys enforced the drop is refused while child rows
 * exist, and the pragma that disables enforcement is a no-op inside a
 * transaction - hence `transaction: false` below for this migration and the
 * explicit toggle on SQLite. Other dialects alter the column in place and
 * need neither.
 */
async function withForeignKeysOff(
  ctx: MigrationContext,
  run: () => Promise<void>,
): Promise<void> {
  if (!String(ctx.connection.dialect).toLowerCase().includes('sqlite')) {
    await run();
    return;
  }
  const client = await ctx.connection.client<RawClient>();
  await client.raw('PRAGMA foreign_keys = OFF');
  try {
    await run();
  } finally {
    await client.raw('PRAGMA foreign_keys = ON');
  }
}

const PENDING = 'pending';
const MIGRATED = 'migrated';

/**
 * Moves the organization e-mail off the company and onto the person it
 * belongs to:
 *
 * - a company with exactly one contact whose e-mail is empty hands its
 *   address to that contact;
 * - a contact that already has an e-mail is never overwritten;
 * - every address that cannot be assigned without guessing (no contact,
 *   several contacts, one contact that already has an address) is kept in
 *   crmCompanyEmailMigrationReview for an explicit administrative decision,
 *   together with the company name snapshot and the original address;
 * - only after that backfill is `crmCompanies.email` dropped.
 *
 * The review collection is deliberately not part of the company model and
 * has no foreign key: it must outlive a deleted company and stay unreachable
 * through ordinary CRM endpoints. Rows whose address was moved automatically
 * are recorded as `migrated`; `pending` rows wait for `resolved` (assigned to
 * a chosen contact) or `obsolete` (marked as no longer valid).
 *
 * `down` re-adds the column and restores every original company address from
 * the review snapshot. It never writes to crmContacts. If an address was also
 * assigned to a contact after `up`, the company gets its own copy back; that
 * duplicate is the explicit rollback conflict, and no contact data is lost.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612180001_crm_company_email_to_contacts',
  transaction: false,
  async up(ctx) {
    const { builder, query } = ctx;
    await builder.createCollection('crmCompanyEmailMigrationReview', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.string('companyName', { length: 255 }).nullable();
      c.string('legacyEmail', { length: 255 }).notNull();
      c.string('status', { length: 32 }).notNull().defaultTo(PENDING);
      c.string('resolutionContactId', { length: 64 }).nullable();
      c.datetimeTz('resolvedAt').nullable();
      c.string('resolvedBy', { length: 64 }).nullable();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.index('companyId', { name: 'ix_crm_company_email_review_company' });
      c.index('status', { name: 'ix_crm_company_email_review_status' });
    });

    const companies = await query
      .selectFrom('crmCompanies')
      .select(['id', 'name', 'email'])
      .where('email', 'is not', null)
      .where('email', '!=', '')
      .execute();
    const now = new Date().toISOString();
    const reviews: Array<Record<string, unknown>> = [];
    for (const company of companies) {
      const legacyEmail = String(company.email);
      const contacts = await query
        .selectFrom('crmContacts')
        .select(['id', 'email'])
        .where('companyId', '=', company.id)
        .execute();
      const onlyContact = contacts.length === 1 ? contacts[0] : undefined;
      const canMove =
        onlyContact !== undefined && canContactReceive(onlyContact.email);
      if (onlyContact && canMove) {
        // The empty check is repeated in the write itself: a concurrent
        // contact edit must not be overwritten.
        await query
          .updateTable('crmContacts')
          .set({ email: legacyEmail })
          .where('id', '=', onlyContact.id)
          .where((eb) =>
            eb.or([eb('email', 'is', null), eb('email', '=', '')]),
          )
          .execute();
      }
      reviews.push({
        id: randomUUID(),
        companyId: company.id,
        companyName: (company.name as string | null) ?? null,
        legacyEmail,
        status: canMove ? MIGRATED : PENDING,
        resolutionContactId: canMove && onlyContact ? onlyContact.id : null,
        resolvedAt: canMove ? now : null,
        resolvedBy: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    for (let offset = 0; offset < reviews.length; offset += 500) {
      await query
        .insertInto('crmCompanyEmailMigrationReview')
        .values(reviews.slice(offset, offset + 500))
        .execute();
    }

    await withForeignKeysOff(ctx, async () => {
      await builder.alterCollection('crmCompanies', (c) => {
        c.dropField('email');
      });
    });
  },
  async down(ctx) {
    const { builder, query } = ctx;
    await withForeignKeysOff(ctx, async () => {
      await builder.alterCollection('crmCompanies', (c) => {
        c.string('email', { length: 255 }).nullable();
      });
    });
    // Restore the original company values from the snapshot. Contacts are
    // left untouched, so a manually resolved address can exist in both places
    // after a rollback; that is the explicit, non-destructive conflict.
    const reviews = await query
      .selectFrom('crmCompanyEmailMigrationReview')
      .select(['companyId', 'legacyEmail'])
      .execute();
    for (const review of reviews) {
      await query
        .updateTable('crmCompanies')
        .set({ email: review.legacyEmail })
        .where('id', '=', review.companyId)
        .execute();
    }
    await builder.dropCollection('crmCompanyEmailMigrationReview');
  },
});

/** Whether a contact's current e-mail is empty and may take the company one. */
function canContactReceive(email: unknown): boolean {
  return email === null || email === undefined || email === '';
}

export default migration;
