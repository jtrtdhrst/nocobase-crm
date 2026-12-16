import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { validateMigrations, validateSeeds } from '@nocobase/db';
import { describeMigration } from '@nocobase/app-testing/server';
import { describe, expect, it } from 'vitest';

const migrationsDirectory = fileURLToPath(
  new URL('../../database/migrations', import.meta.url),
);
const seedsDirectory = fileURLToPath(
  new URL('../../database/seeds', import.meta.url),
);
const migrations = [
  {
    packageName: '@nocobase/app-plugin-ai-data-privacy-guard',
    directory: migrationsDirectory,
  },
];

describe('@nocobase/app-plugin-ai-data-privacy-guard', () => {
  it('loads its migrations and seeds', async () => {
    await expect(
      validateMigrations(migrationsDirectory),
    ).resolves.toBeInstanceOf(Array);
    await expect(validateSeeds(seedsDirectory)).resolves.toBeInstanceOf(Array);
  });
});

// Runs once the example migration is enabled, on SQLite by default and on the dialect NOCOBASE_TEST_DB_DIALECT names
// otherwise. Every migration gets a test of this shape: it applies, rolls back and reapplies the migration and checks
// that the schema matches its metadata after each step.
if (
  existsSync(
    fileURLToPath(
      new URL(
        '../../database/migrations/202612160001_create_ai_privacy_guard.ts',
        import.meta.url,
      ),
    ),
  )
) {
  describeMigration('202612160001_create_ai_privacy_guard', {
    sources: migrations,
    up: async ({ expectCollection }) => {
      await expectCollection('aiPrivacyPolicies').toHaveField('collection', {
        type: 'string',
        nullable: false,
        length: 128,
      });
      await expectCollection('aiPrivacyPolicies').toHaveField('action', {
        type: 'string',
        nullable: false,
        length: 16,
      });
      await expectCollection('aiPrivacyAuditEvents').toHaveField('decision', {
        type: 'string',
        nullable: false,
        length: 32,
      });
    },
    down: async ({ expectCollection }) => {
      await expectCollection('aiPrivacyPolicies').not.toExist();
    },
  });
}
