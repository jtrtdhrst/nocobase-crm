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
 * SQLite rebuilds a table to change a column's nullability, and the rebuild
 * drops the old table. With foreign keys enforced the drop is refused while
 * child rows exist, and the pragma that disables enforcement is a no-op
 * inside a transaction — hence `transaction: false` below for this
 * migration and the explicit toggle on SQLite. Other dialects alter the
 * column in place and need neither.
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

/**
 * Lets a CRM client be a person, an organization, or a person linked to an
 * organization, without dummy company records:
 *
 * - contacts and opportunities no longer require a company;
 * - companies gain optional Polish business identifiers;
 * - leads gain a minimal intake record (source, summary, requested outcome)
 *   and their own prospect status, kept independent of the opportunity
 *   pipeline stage a converted lead later enters;
 * - crmClientRelationships records who the client is for a lead or an
 *   opportunity, and who the other parties are, in one model. Existing
 *   company/contact links are backfilled as the client relationship.
 *
 * This migration sorts after 202612150001_add_crm_lead_mail_sources, so on
 * an installation that has both, the Mail source columns land first and
 * this one only adds its own columns.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612150002_crm_person_and_organization_clients',
  transaction: false,
  async up(ctx) {
    const { builder, query } = ctx;
    await builder.alterCollection('crmCompanies', (c) => {
      // `nip`, `regon` and `krs` already exist from the company VAT lookup
      // migration; this one adds the remaining identity pieces and the
      // uniqueness the client model needs.
      c.string('legalForm', { length: 128 }).nullable();
      c.unique('nip', { name: 'uq_crm_companies_nip' });
      // KRS stays indexed, not unique: the VAT registry can report a KRS that
      // already belongs to another company row (branches, data corrections),
      // and a unique constraint would make that enrichment fail.
      c.index('krs', { name: 'ix_crm_companies_krs' });
      c.index('regon', { name: 'ix_crm_companies_regon' });
    });
    await withForeignKeysOff(ctx, async () => {
      await builder.alterCollection('crmContacts', (c) => {
        c.alterField('companyId', { type: 'string', length: 64, nullable: true });
      });
      await builder.alterCollection('crmOpportunities', (c) => {
        c.alterField('companyId', { type: 'string', length: 64, nullable: true });
      });
    });
    await builder.alterCollection('crmLeads', (c) => {
      c.string('intakeSource', { length: 32 }).nullable();
      c.string('intakeSummary', { length: 1000 }).nullable();
      c.string('requestedOutcome', { length: 1000 }).nullable();
      c.string('prospectStatus', { length: 32 }).notNull().defaultTo('new');
    });
    await builder.createCollection('crmClientRelationships', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('leadId', { length: 64 }).nullable();
      c.string('opportunityId', { length: 64 }).nullable();
      c.string('contactId', { length: 64 }).nullable();
      c.string('companyId', { length: 64 }).nullable();
      c.string('partyRole', { length: 32 }).notNull().defaultTo('client');
      c.string('ownerId', { length: 64 }).notNull();
      c.foreignKey('leadId', {
        references: { collection: 'crmLeads', fields: ['id'] },
        name: 'fk_crm_client_relationships_lead',
      });
      c.foreignKey('opportunityId', {
        references: { collection: 'crmOpportunities', fields: ['id'] },
        name: 'fk_crm_client_relationships_opportunity',
      });
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_client_relationships_contact',
      });
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_client_relationships_company',
      });
      c.unique(['leadId', 'contactId', 'companyId', 'partyRole'], {
        name: 'uq_crm_client_relationships_lead_party',
      });
      c.unique(['opportunityId', 'contactId', 'companyId', 'partyRole'], {
        name: 'uq_crm_client_relationships_opportunity_party',
      });
      c.index('leadId', { name: 'ix_crm_client_relationships_lead' });
      c.index('opportunityId', { name: 'ix_crm_client_relationships_opportunity' });
      c.index('contactId', { name: 'ix_crm_client_relationships_contact' });
      c.index('companyId', { name: 'ix_crm_client_relationships_company' });
      c.index('ownerId', { name: 'ix_crm_client_relationships_owner' });
    });

    // A lead that was already converted reached the end of its prospect
    // lifecycle; its opportunity stage stays its own field to change.
    await query
      .updateTable('crmLeads')
      .set({ prospectStatus: 'converted' })
      .where('convertedOpportunityId', 'is not', null)
      .execute();

    // Backfill the client relationship from the links every existing lead
    // and opportunity already carries. Query cannot express an
    // insert-select with generated ids, so rows are read once and inserted
    // in batches through the same query adapter.
    const backfill = async (
      table: string,
      subjectKey: 'leadId' | 'opportunityId',
    ): Promise<void> => {
      const rows = await query
        .selectFrom(table)
        .select(['id', 'companyId', 'contactId', 'ownerId'])
        .execute();
      const relationships = rows
        .filter((row) => row.companyId != null || row.contactId != null)
        .map((row) => ({
          id: randomUUID(),
          [subjectKey]: row.id as string,
          companyId: (row.companyId as string | null) ?? null,
          contactId: (row.contactId as string | null) ?? null,
          partyRole: 'client',
          ownerId: row.ownerId as string,
        }));
      for (let offset = 0; offset < relationships.length; offset += 500) {
        await query
          .insertInto('crmClientRelationships')
          .values(relationships.slice(offset, offset + 500))
          .execute();
      }
    };
    await backfill('crmOpportunities', 'opportunityId');
    await backfill('crmLeads', 'leadId');
  },
  async down(ctx) {
    const { builder } = ctx;
    await builder.dropCollection('crmClientRelationships');
    await builder.alterCollection('crmLeads', (c) => {
      c.dropField('prospectStatus');
      c.dropField('requestedOutcome');
      c.dropField('intakeSummary');
      c.dropField('intakeSource');
    });
    await withForeignKeysOff(ctx, async () => {
      await builder.alterCollection('crmOpportunities', (c) => {
        c.alterField('companyId', { type: 'string', length: 64, nullable: false });
      });
      await builder.alterCollection('crmContacts', (c) => {
        c.alterField('companyId', { type: 'string', length: 64, nullable: false });
      });
    });
    await builder.alterCollection('crmCompanies', (c) => {
      c.dropConstraint('uq_crm_companies_nip');
      c.dropIndex('ix_crm_companies_krs');
      c.dropIndex('ix_crm_companies_regon');
    });
    await builder.alterCollection('crmCompanies', (c) => {
      // The other Polish identifier columns belong to the earlier VAT
      // lookup migration and stay after this one rolls back.
      c.dropField('legalForm');
    });
  },
});

export default migration;
