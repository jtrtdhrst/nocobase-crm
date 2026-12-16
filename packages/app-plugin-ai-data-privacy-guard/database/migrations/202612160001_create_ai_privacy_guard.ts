import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Stores the AI field-disclosure policies and the redacted audit trail of
 * the AI Data Privacy Guard. Neither table ever holds a business value.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612160001_create_ai_privacy_guard',

  async up({ builder }) {
    await builder.createCollection('aiPrivacyPolicies', (collection) => {
      collection.increments('id');
      collection.string('collection', { length: 128, nullable: false });
      collection.string('field', { length: 256, nullable: false });
      collection.string('action', { length: 16, nullable: false });
      collection.string('agentId', { length: 128, nullable: true });
      collection.string('toolId', { length: 128, nullable: true });
      collection.integer('maskSuffix', { nullable: true });
      collection.boolean('enabled', { nullable: false });
      collection.datetime('createdAt', { nullable: false });
      collection.datetime('updatedAt', { nullable: false });
      collection.index('collection', {
        name: 'ix_ai_privacy_policies_collection',
      });
    });
    await builder.createCollection('aiPrivacyAuditEvents', (collection) => {
      collection.increments('id');
      collection.string('actorUserId', { length: 64, nullable: false });
      collection.string('agentId', { length: 128, nullable: true });
      collection.string('toolId', { length: 128, nullable: true });
      collection.string('collection', { length: 128, nullable: false });
      collection.string('decision', { length: 32, nullable: false });
      collection.string('correlationId', { length: 64, nullable: false });
      collection.integer('fieldCount', { nullable: false });
      collection.datetime('createdAt', { nullable: false });
      collection.index('createdAt', {
        name: 'ix_ai_privacy_audit_created_at',
      });
    });
  },

  async down({ builder }) {
    await builder.dropCollection('aiPrivacyAuditEvents');
    await builder.dropCollection('aiPrivacyPolicies');
  },
});

export default migration;
