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
 * A company is an organization; an email address belongs to a person. This
 * migration removes `crmCompanies.email` without losing a value:
 *
 * - a company with exactly one contact whose email is empty hands its address
 *   to that contact;
 * - every other value (no contact, several contacts, or the single contact
 *   already has an email) stays in `crmCompanyEmailMigrationReview` for an
 *   administrator to assign to a person or mark outdated;
 * - only then is the company column dropped.
 *
 * The review table carries plain id snapshots, not foreign keys, so a decision
 * trail survives a later deletion of the company or contact it names.
 *
 * `down` restores the company column and the values that were never resolved by
 * a person. A manual resolution makes the rollback refuse explicitly: putting
 * the address back on the company as well would duplicate it, and the migration
 * never overwrites contact data.
 */
const REVIEW_COLLECTION = 'crmCompanyEmailMigrationReview';

const REVIEW_STATUS = {
  pending: 'pending',
  transferred: 'transferred',
  assigned: 'assigned',
  outdated: 'outdated',
} as const;

type MigrationConnection = MigrationContext['connection'];

/**
 * SQLite rebuilds a table to add or drop a column, and the rebuild drops the
 * old table. With foreign keys enforced that drop is refused while child rows
 * (contacts, opportunities, notes) exist, and the pragma is a no-op inside a
 * transaction - hence `transaction: false` on this migration and the explicit
 * toggle here. Other dialects alter the table in place.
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

/** The physical column exists; a declaratively synced database can differ from migration history. */
async function hasColumn(
  connection: MigrationConnection,
  table: string,
  column: string,
): Promise<boolean> {
  const dialect = String(connection.dialect).toLowerCase();
  const client = await connection.client<RawClient>();
  if (dialect.includes('sqlite')) {
    const rows = await client.raw<Array<{ name: string }>>(
      `PRAGMA table_info(${table})`,
    );
    return rows.some((row) => row.name === column);
  }
  const rows = await client.raw<Array<{ column_name: string }>>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = '${table}' AND column_name = '${column}'`,
  );
  return rows.length > 0;
}

/**
 * The physical table exists. A rerun after a failure between creating the
 * review table and dropping the company column must continue, not create it
 * twice.
 */
async function hasTable(
  connection: MigrationConnection,
  table: string,
): Promise<boolean> {
  const dialect = String(connection.dialect).toLowerCase();
  const client = await connection.client<RawClient>();
  if (dialect.includes('sqlite')) {
    const rows = await client.raw<Array<{ name: string }>>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${table}'`,
    );
    return rows.length > 0;
  }
  const rows = await client.raw<Array<{ table_name: string }>>(
    `SELECT table_name FROM information_schema.tables WHERE table_name = '${table}'`,
  );
  return rows.length > 0;
}

interface ReviewRow {
  readonly id: string;
  readonly companyId: string | null;
  readonly companyName: string | null;
  readonly legacyEmail: string;
  readonly status: string;
  readonly resolutionContactId: string | null;
  readonly resolvedAt: Date | string | null;
  readonly resolvedBy: string | null;
  readonly decisionNote: string | null;
  readonly createdAt: Date | string;
}

/**
 * Why a rollback cannot be silent, or `null` when every legacy value can be
 * restored without touching a person's decision. Exported for its own test;
 * `down` uses it before changing anything.
 */
export function rollbackConflict(
  reviews: readonly Pick<
    ReviewRow,
    'companyId' | 'legacyEmail' | 'status' | 'resolutionContactId'
  >[],
): string | null {
  const resolved = reviews.filter(
    (row) =>
      row.status === REVIEW_STATUS.assigned ||
      row.status === REVIEW_STATUS.outdated,
  );
  if (resolved.length === 0) return null;
  const lines = resolved.map(
    (row) =>
      `${row.companyId ?? '(missing company)'}: ${row.legacyEmail} -> ${
        row.status === REVIEW_STATUS.outdated
          ? 'marked outdated'
          : `contact ${row.resolutionContactId ?? '(unknown)'}`
      }`,
  );
  return [
    'Rolling back would conflict with addresses already resolved by an administrator:',
    ...lines,
    'Restoring them to the company would duplicate contact data. Review or clear crmCompanyEmailMigrationReview decisions before rolling back.',
  ].join('\n');
}

const migration: MigrationDefinition = defineMigration({
  name: '202612190001_remove_crm_company_email',
  transaction: false,
  async up(ctx) {
    const { builder, query, connection } = ctx;
    // A previous attempt may have finished the data move but not recorded
    // itself. The column is the marker: once it is gone, there is nothing left
    // to preserve and a rerun must not duplicate the review rows.
    if (!(await hasColumn(connection, 'crm_companies', 'email'))) return;
    const now = new Date();
    const reviewExists = await hasTable(
      connection,
      'crm_company_email_migration_review',
    );
    if (!reviewExists) {
      await builder.createCollection(REVIEW_COLLECTION, (c) => {
        c.string('id', { length: 64 }).primary().notNull();
        c.string('companyId', { length: 64 }).nullable();
        c.string('companyName', { length: 255 }).nullable();
        c.string('legacyEmail', { length: 255 }).notNull();
        // pending | transferred | assigned | outdated
        c.string('status', { length: 32 }).notNull().defaultTo('pending');
        c.string('resolutionContactId', { length: 64 }).nullable();
        c.datetimeTz('resolvedAt').nullable();
        c.string('resolvedBy', { length: 64 }).nullable();
        c.text('decisionNote').nullable();
        c.datetimeTz('createdAt').notNull();
        c.index('companyId', { name: 'ix_crm_company_email_review_company' });
        c.index('status', { name: 'ix_crm_company_email_review_status' });
      });
    }
    // A partial rerun keeps what the earlier attempt already decided.
    const handled = new Set(
      (
        reviewExists
          ? await query
              .selectFrom(REVIEW_COLLECTION)
              .select(['companyId', 'legacyEmail'])
              .execute()
          : []
      ).map(
        (row) => `${String(row.companyId)}\u0000${String(row.legacyEmail)}`,
      ),
    );

    const companies = await query
      .selectFrom('crmCompanies')
      .select(['id', 'name', 'email'])
      .where('email', 'is not', null)
      .execute();
    const legacy = companies
      .map((company) => ({
        id: String(company.id),
        name: (company.name as string | null) ?? null,
        email:
          typeof company.email === 'string' ? company.email.trim() : '',
      }))
      .filter((company) => company.email.length > 0);
    if (legacy.length === 0) {
      await withForeignKeysOff(ctx, async () => {
        await builder.alterCollection('crmCompanies', (c) =>
          c.dropField('email'),
        );
      });
      return;
    }

    const contacts = await query
      .selectFrom('crmContacts')
      .select(['id', 'companyId', 'email'])
      .where(
        'companyId',
        'in',
        legacy.map((company) => company.id),
      )
      .execute();
    const contactsByCompany = new Map<
      string,
      Array<{ id: string; email: string }>
    >();
    for (const contact of contacts) {
      const companyId = contact.companyId;
      if (typeof companyId !== 'string') continue;
      const list = contactsByCompany.get(companyId) ?? [];
      list.push({
        id: String(contact.id),
        email:
          typeof contact.email === 'string' ? contact.email.trim() : '',
      });
      contactsByCompany.set(companyId, list);
    }

    const reviews: ReviewRow[] = [];
    for (const company of legacy) {
      if (handled.has(`${company.id}\u0000${company.email}`)) continue;
      const companyContacts = contactsByCompany.get(company.id) ?? [];
      const soleContact =
        companyContacts.length === 1 ? companyContacts[0] : null;
      if (
        soleContact &&
        (soleContact.email.length === 0 || soleContact.email === company.email)
      ) {
        if (soleContact.email.length === 0) {
          await query
            .updateTable('crmContacts')
            .set({ email: company.email })
            .where('id', '=', soleContact.id)
            .execute();
        }
        reviews.push({
          id: randomUUID(),
          companyId: company.id,
          companyName: company.name,
          legacyEmail: company.email,
          status: REVIEW_STATUS.transferred,
          resolutionContactId: soleContact.id,
          resolvedAt: now,
          resolvedBy: null,
          decisionNote:
            'Moved automatically: the company had exactly one contact person without an email.',
          createdAt: now,
        });
        continue;
      }
      reviews.push({
        id: randomUUID(),
        companyId: company.id,
        companyName: company.name,
        legacyEmail: company.email,
        status: REVIEW_STATUS.pending,
        resolutionContactId: null,
        resolvedAt: null,
        resolvedBy: null,
        decisionNote:
          companyContacts.length === 0
            ? 'The company has no contact person.'
            : companyContacts.length > 1
              ? 'The company has several contact persons; the owner is not guessed.'
              : 'The only contact person already has an email; it was not overwritten.',
        createdAt: now,
      });
    }
    if (reviews.length > 0) {
      await query
        .insertInto(REVIEW_COLLECTION)
        .values(reviews as unknown as Array<Record<string, unknown>>)
        .execute();
    }
    await withForeignKeysOff(ctx, async () => {
      await builder.alterCollection('crmCompanies', (c) => c.dropField('email'));
    });
  },
  async down(ctx) {
    const { builder, query, connection } = ctx;
    // Decide before touching the schema: the migration is not transactional,
    // so a refused rollback must leave the column state it found.
    const reviews = (await query
      .selectFrom(REVIEW_COLLECTION)
      .select([
        'id',
        'companyId',
        'companyName',
        'legacyEmail',
        'status',
        'resolutionContactId',
        'resolvedAt',
        'resolvedBy',
        'decisionNote',
        'createdAt',
      ])
      .execute()) as unknown as ReviewRow[];
    const conflict = rollbackConflict(reviews);
    if (conflict) throw new Error(conflict);

    if (!(await hasColumn(connection, 'crm_companies', 'email'))) {
      await withForeignKeysOff(ctx, async () => {
        await builder.alterCollection('crmCompanies', (c) => {
          c.string('email', { length: 255 }).nullable();
        });
      });
    }

    const companies = await query
      .selectFrom('crmCompanies')
      .select(['id', 'email'])
      .execute();
    const companyEmail = new Map(
      companies.map((company) => [
        String(company.id),
        (company.email as string | null) ?? null,
      ]),
    );
    for (const review of reviews) {
      if (!review.companyId) continue;
      const current = companyEmail.get(review.companyId);
      if (current === undefined) continue;
      if (current && current !== review.legacyEmail) {
        throw new Error(
          `Rolling back would overwrite the email of company ${review.companyId} (${current}) with the legacy value ${review.legacyEmail}. Review the company first.`,
        );
      }
      if (current === review.legacyEmail) continue;
      await query
        .updateTable('crmCompanies')
        .set({ email: review.legacyEmail })
        .where('id', '=', review.companyId)
        .execute();
    }
    await builder.dropCollection(REVIEW_COLLECTION);
  },
});

export default migration;
