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
      c.text('celeBiznesowe').nullable();
      c.text('problemyBiznesowe').nullable();
      c.text('potrzebyZakupowe').nullable();
      c.text('obecneRozwiazania').nullable();
      c.text('konkurencja').nullable();
      c.string('zakresBudzetu', { length: 255 }).nullable();
      c.text('kryteriaZakupu').nullable();
      // Decision roles and process only. Do not enter named natural persons.
      c.text('strukturaDecyzyjna').nullable();
      c.text('obiekcje').nullable();
      c.text('historiaNegocjacji').nullable();
      c.text('warunkiHandlowe').nullable();
      c.text('warunkiUmowy').nullable();
      c.text('historiaRelacji').nullable();
      c.text('nastepnyKrok').nullable();
      c.date('dataNastepnegoKontaktu').nullable();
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
