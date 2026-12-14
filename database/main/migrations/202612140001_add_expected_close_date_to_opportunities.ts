import { defineMigration, type MigrationDefinition } from '@nocobase/db';

const migration: MigrationDefinition = defineMigration({
  name: '202612140001_add_expected_close_date_to_opportunities',
  async up({ builder }) {
    await builder.alterCollection('crmOpportunities', (collection) => {
      collection.date('expectedCloseDate').nullable();
    });
  },
  async down({ builder }) {
    await builder.alterCollection('crmOpportunities', (collection) => {
      collection.dropField('expectedCloseDate');
    });
  },
});

export default migration;
