import { defineMigration, type MigrationContext, type MigrationDefinition } from '@nocobase/db';

type RawClient = {
  raw<T = unknown>(sql: string, bindings?: unknown[]): Promise<T>;
};

async function hasExpectedCloseDateColumn(ctx: MigrationContext): Promise<boolean> {
  try {
    const dialect = String(ctx.connection.dialect).toLowerCase();
    const client = await ctx.connection.client<RawClient>();
    if (dialect.includes('sqlite')) {
      const rows = await client.raw<Array<{ name: string }>>('PRAGMA table_info(crm_opportunities)');
      return Array.isArray(rows) && rows.some((row) => row.name === 'expected_close_date');
    }
    const result = await client.raw<unknown>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'crm_opportunities' AND column_name = 'expected_close_date'",
    );
    const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows) ?? [];
    return rows.length > 0;
  } catch {
    const definition = await ctx.builder.getCollection('crmOpportunities');
    return definition?.fields?.some((field) => field.name === 'expectedCloseDate') ?? false;
  }
}

const migration: MigrationDefinition = defineMigration({
  name: '202612140002_add_expected_close_date_to_opportunities',
  async up(ctx) {
    // Idempotent: the column may already exist when this migration runs
    // against a database whose schema was synced declaratively (for
    // example the Test database previously deployed from
    // build/pristine-template, which has no such migration). Adding it
    // again fails with "duplicate column name: expected_close_date".
    // Physical column existence is the ground truth. The native
    // MigrationContext (@nocobase/db 1.0.0-beta.33) exposes builder and
    // connection; there is no sequelize handle.
    if (!(await hasExpectedCloseDateColumn(ctx))) {
      await ctx.builder.alterCollection('crmOpportunities', (collection) => {
        collection.date('expectedCloseDate').nullable();
      });
    }
  },
  async down(ctx) {
    if (await hasExpectedCloseDateColumn(ctx)) {
      await ctx.builder.alterCollection('crmOpportunities', (collection) => {
        collection.dropField('expectedCloseDate');
      });
    }
  },
});

export default migration;
