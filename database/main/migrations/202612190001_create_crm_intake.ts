import {
  defineMigration,
  type CollectionBuilder,
  type MigrationDefinition,
} from '@nocobase/db';

/**
 * Durable CRM intake state and the indexes the Lifecycle store needs.
 *
 * - `crmIntakeReceipts` makes the signed external route idempotent per
 *   source + event id, with the payload hash detecting a changed retry.
 * - `crmIntakeOutbox` holds required effects committed with the business
 *   write, so a lost dispatch or a failing worker is retried and never lost.
 * - The Lifecycle history and effect-run tables already exist; their lookup
 *   and retry columns get the missing indexes here, guarded so a database
 *   that already declares them (declarative sync) applies cleanly.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612190001_create_crm_intake',
  async up({ builder }) {
    await builder.createCollection('crmIntakeReceipts', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('source', { length: 64 }).notNull();
      c.string('eventId', { length: 128 }).notNull();
      c.string('payloadHash', { length: 64 }).notNull();
      c.string('status', { length: 16 }).notNull();
      c.json('result').nullable();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.datetimeTz('expiresAt').notNull();
      c.unique(['source', 'eventId'], {
        name: 'uq_crm_intake_receipts_event',
      });
      c.index('expiresAt', { name: 'ix_crm_intake_receipts_expiry' });
    });

    await builder.createCollection('crmIntakeOutbox', (c) => {
      c.string('id', { length: 64 }).primary().notNull();
      c.string('source', { length: 64 }).notNull();
      c.string('eventId', { length: 128 }).notNull();
      c.string('kind', { length: 64 }).notNull();
      c.json('payload').notNull();
      c.string('status', { length: 16 }).notNull().defaultTo('pending');
      c.integer('attempts').notNull().defaultTo(0);
      c.integer('maxAttempts').notNull().defaultTo(10);
      c.text('error').nullable();
      c.datetimeTz('createdAt').notNull();
      c.datetimeTz('updatedAt').notNull();
      c.datetimeTz('processedAt').nullable();
      c.unique(['source', 'eventId', 'kind'], {
        name: 'uq_crm_intake_outbox_effect',
      });
      c.index(['status', 'createdAt'], {
        name: 'ix_crm_intake_outbox_pending',
      });
    });

    await addIndex(
      builder,
      'lifecycleEffectRuns',
      { fields: ['status', 'runAfter'], name: 'ix_lifecycle_effect_runs_due' },
    );
    await addIndex(
      builder,
      'lifecycleEffectRuns',
      { fields: ['lifecycle', 'recordId'], name: 'ix_lifecycle_effect_runs_record' },
    );
    await addIndex(
      builder,
      'lifecycleEffectRuns',
      { fields: ['transitionId'], name: 'ix_lifecycle_effect_runs_transition' },
    );
    await addIndex(
      builder,
      'lifecycleTransitions',
      {
        fields: ['lifecycle', 'recordId', 'at'],
        name: 'ix_lifecycle_transitions_record_at',
      },
    );
  },
  async down({ builder }) {
    await dropIndex(builder, 'lifecycleTransitions', 'ix_lifecycle_transitions_record_at');
    await dropIndex(builder, 'lifecycleEffectRuns', 'ix_lifecycle_effect_runs_transition');
    await dropIndex(builder, 'lifecycleEffectRuns', 'ix_lifecycle_effect_runs_record');
    await dropIndex(builder, 'lifecycleEffectRuns', 'ix_lifecycle_effect_runs_due');
    await builder.dropCollection('crmIntakeOutbox');
    await builder.dropCollection('crmIntakeReceipts');
  },
});

async function addIndex(
  builder: CollectionBuilder,
  collection: string,
  index: { fields: string[]; name: string },
): Promise<void> {
  if (!(await builder.hasCollection(collection))) return;
  const definition = await builder.getCollection(collection);
  if (definition?.indexes?.some((item) => item.name === index.name)) return;
  await builder.addIndex(collection, index);
}

async function dropIndex(
  builder: CollectionBuilder,
  collection: string,
  name: string,
): Promise<void> {
  if (!(await builder.hasCollection(collection))) return;
  const definition = await builder.getCollection(collection);
  if (!definition?.indexes?.some((item) => item.name === name)) return;
  await builder.dropIndex(collection, name);
}

export default migration;
