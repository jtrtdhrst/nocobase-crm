import { defineMigration, type MigrationDefinition } from '@nocobase/db';

const DEFAULTS: ReadonlyArray<readonly [string, string, string]> = [
  ['crmCompanyBusinessContext', 'id', 'ALLOW'],
  ['crmCompanyBusinessContext', 'companyId', 'ALLOW'],
  ['crmCompanyBusinessContext', 'celeBiznesowe', 'ALLOW'],
  ['crmCompanyBusinessContext', 'problemyBiznesowe', 'ALLOW'],
  ['crmCompanyBusinessContext', 'potrzebyZakupowe', 'ALLOW'],
  ['crmCompanyBusinessContext', 'obecneRozwiazania', 'ALLOW'],
  ['crmCompanyBusinessContext', 'konkurencja', 'ALLOW'],
  ['crmCompanyBusinessContext', 'zakresBudzetu', 'ALLOW'],
  ['crmCompanyBusinessContext', 'kryteriaZakupu', 'ALLOW'],
  ['crmCompanyBusinessContext', 'strukturaDecyzyjna', 'ALLOW'],
  ['crmCompanyBusinessContext', 'obiekcje', 'ALLOW'],
  ['crmCompanyBusinessContext', 'historiaNegocjacji', 'ALLOW'],
  ['crmCompanyBusinessContext', 'warunkiHandlowe', 'ALLOW'],
  ['crmCompanyBusinessContext', 'warunkiUmowy', 'ALLOW'],
  ['crmCompanyBusinessContext', 'historiaRelacji', 'ALLOW'],
  ['crmCompanyBusinessContext', 'nastepnyKrok', 'ALLOW'],
  ['crmCompanyBusinessContext', 'dataNastepnegoKontaktu', 'ALLOW'],
];

/**
 * Adds a global, non-identifying business-context allowlist for existing
 * installations of AI Data Privacy Guard. Personal-data field guards and
 * patterns remain hard-coded in sanitize.ts and cannot be lifted by ALLOW.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612170004_seed_company_business_context_ai_policies',
  async up({ query }) {
    const existing = await query
      .selectFrom('aiPrivacyPolicies')
      .select(['collection', 'field', 'agentId', 'toolId'])
      .execute();
    const global = new Set(
      existing
        .filter((row) => row.agentId === null && row.toolId === null)
        .map((row) => `${row.collection}.${row.field}`),
    );
    const missing = DEFAULTS.filter(
      ([collection, field]) => !global.has(`${collection}.${field}`),
    );
    if (missing.length === 0) return;
    const now = new Date();
    await query
      .insertInto('aiPrivacyPolicies')
      .values(
        missing.map(([collection, field, action]) => ({
          collection,
          field,
          action,
          agentId: null,
          toolId: null,
          maskSuffix: null,
          enabled: true,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .execute();
  },
  async down({ query }) {
    await query
      .deleteFrom('aiPrivacyPolicies')
      .where('collection', '=', 'crmCompanyBusinessContext')
      .where('agentId', 'is', null)
      .where('toolId', 'is', null)
      .execute();
  },
});

export default migration;
