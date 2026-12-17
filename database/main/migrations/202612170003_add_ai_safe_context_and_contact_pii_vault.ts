import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Separates non-identifying commercial context from direct personal
 * identifiers. Business context remains plaintext and can be exposed through
 * the AI allowlist. Personal identifiers are stored only as authenticated
 * ciphertext in crmContactPrivateData.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170003_add_ai_safe_context_and_contact_pii_vault',
  async up({ builder }) {
    await builder.createCollection('crmCompanyBusinessContext', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.text('businessGoals').nullable();
      c.text('businessProblems').nullable();
      c.text('purchasingNeeds').nullable();
      c.text('currentSolutions').nullable();
      c.text('competitors').nullable();
      c.string('budgetRange', { length: 255 }).nullable();
      c.text('purchaseCriteria').nullable();
      // Decision roles and process only. Do not enter named natural persons.
      c.text('decisionStructure').nullable();
      c.text('objections').nullable();
      c.text('negotiationHistory').nullable();
      c.text('commercialTerms').nullable();
      c.text('contractTerms').nullable();
      c.text('relationshipHistory').nullable();
      c.text('nextStep').nullable();
      c.date('nextContactDate').nullable();
      c.string('createdBy', { length: 64 }).notNull();
      c.string('updatedBy', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_crm_company_business_context_company',
      });
      c.unique(['companyId'], {
        name: 'uq_crm_company_business_context_company',
      });
      c.index('updatedAt', { name: 'ix_crm_company_business_context_updated' });
    });

    await builder.createCollection('crmContactPrivateData', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('contactId', { length: 64 }).notNull();
      c.text('ciphertext').notNull();
      c.string('nonce', { length: 32 }).notNull();
      c.string('authTag', { length: 32 }).notNull();
      c.text('wrappedDek').notNull();
      c.string('wrappedDekNonce', { length: 32 }).notNull();
      c.string('wrappedDekAuthTag', { length: 32 }).notNull();
      c.string('keyId', { length: 128 }).notNull();
      c.string('algorithm', { length: 24 }).notNull().defaultTo('AES-256-GCM');
      c.integer('schemaVersion').notNull().defaultTo(1);
      c.integer('revision').notNull().defaultTo(1);
      c.string('createdBy', { length: 64 }).notNull();
      c.string('updatedBy', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.foreignKey('contactId', {
        references: { collection: 'crmContacts', fields: ['id'] },
        name: 'fk_crm_contact_private_data_contact',
      });
      c.unique(['contactId'], {
        name: 'uq_crm_contact_private_data_contact',
      });
      c.index('keyId', { name: 'ix_crm_contact_private_data_key_id' });
    });

    await builder.createCollection('crmContactPrivateDataAuditEvents', (c) => {
      c.bigInt('id').primary().autoIncrement().notNull();
      c.string('actorUserId', { length: 64 }).notNull();
      c.string('contactId', { length: 64 }).notNull();
      c.string('operation', { length: 32 }).notNull();
      c.string('outcome', { length: 16 }).notNull();
      c.integer('fieldCount').notNull().defaultTo(0);
      c.string('correlationId', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.index('contactId', { name: 'ix_crm_contact_private_audit_contact' });
      c.index('createdAt', { name: 'ix_crm_contact_private_audit_date' });
    });
  },

  async down({ builder }) {
    await builder.dropCollection('crmContactPrivateDataAuditEvents');
    await builder.dropCollection('crmContactPrivateData');
    await builder.dropCollection('crmCompanyBusinessContext');
  },
});

export default migration;
