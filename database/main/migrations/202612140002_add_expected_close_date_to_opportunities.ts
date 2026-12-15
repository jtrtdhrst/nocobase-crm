import { defineMigration, type MigrationDefinition } from '@nocobase/db';

const migration: MigrationDefinition = defineMigration({
  name: '202612140002_add_expected_close_date_to_opportunities',
  async up({ builder, db }) {
    // Idempotent: the column may already exist when this migration runs
    // against a database whose schema was synced declaratively (for
    // example the Test database previously deployed from
    // build/pristine-template). Adding it again fails with
    // "duplicate column name: expected_close_date".
    const columns = await db.sequelize.getQueryInterface().describeTable('crm_opportunities');
    if (!columns.expected_close_date) {
      await builder.alterCollection('crmOpportunities', (collection) => {
        collection.date('expectedCloseDate').nullable();
      });
    }
  },
  async down({ builder, db }) {
    const columns = await db.sequelize.getQueryInterface().describeTable('crm_opportunities');
    if (columns.expected_close_date) {
      await builder.alterCollection('crmOpportunities', (collection) => {
        collection.dropField('expectedCloseDate');
      });
    }
  },
});

export default migration;
