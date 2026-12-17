import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Only ciphertext and cryptographic metadata are stored here. The plaintext
 * business context and data-encryption keys never enter database columns.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170003_create_business_context_vault',
  async up({ builder }) {
    await builder.createCollection('businessContextVaultRecords', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('companyId', { length: 64 }).notNull();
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
      c.foreignKey('companyId', {
        references: { collection: 'crmCompanies', fields: ['id'] },
        name: 'fk_business_context_vault_company',
      });
      c.unique(['companyId'], {
        name: 'uq_business_context_vault_company',
      });
      c.index('keyId', { name: 'ix_business_context_vault_key_id' });
    });

    await builder.createCollection('businessContextVaultAuditEvents', (c) => {
      c.bigInt('id').primary().autoIncrement().notNull();
      c.string('actorUserId', { length: 64 }).notNull();
      c.string('companyId', { length: 64 }).notNull();
      c.string('operation', { length: 32 }).notNull();
      c.string('outcome', { length: 16 }).notNull();
      c.integer('fieldCount').notNull().defaultTo(0);
      c.string('correlationId', { length: 64 }).notNull();
      c.datetimeTz('createdAt').notNull();
      c.index('companyId', { name: 'ix_business_context_vault_audit_company' });
      c.index('createdAt', { name: 'ix_business_context_vault_audit_date' });
    });
  },

  async down({ builder }) {
    await builder.dropCollection('businessContextVaultAuditEvents');
    await builder.dropCollection('businessContextVaultRecords');
  },
});

export default migration;
