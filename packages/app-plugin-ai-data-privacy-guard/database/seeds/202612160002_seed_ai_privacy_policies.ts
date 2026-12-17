import { defineSeed, type SeedDefinition } from '@nocobase/db';

/**
 * Default AI disclosure classification for the built-in CRM collections.
 * Only non-confidential identifiers and grouping values are ALLOWed; names,
 * contact data, addresses, amounts and free text are REDACTED for AI.
 * Administrators can change any row in System settings; the seed never
 * overwrites an existing policy; it only inserts missing global defaults.
 */
const DEFAULTS: ReadonlyArray<readonly [string, string, string]> = [
  ['crmCompanies', 'id', 'ALLOW'],
  ['crmCompanies', 'industry', 'ALLOW'],
  ['crmCompanies', 'website', 'ALLOW'],
  ['crmCompanies', 'name', 'REDACT'],
  ['crmCompanies', 'email', 'REDACT'],
  ['crmCompanies', 'phone', 'REDACT'],
  ['crmCompanies', 'address', 'REDACT'],
  ['crmContacts', 'id', 'ALLOW'],
  ['crmContacts', 'companyId', 'ALLOW'],
  ['crmContacts', 'title', 'ALLOW'],
  ['crmContacts', 'firstName', 'REDACT'],
  ['crmContacts', 'lastName', 'REDACT'],
  ['crmContacts', 'email', 'REDACT'],
  ['crmContacts', 'phone', 'REDACT'],
  ['crmOpportunities', 'id', 'ALLOW'],
  ['crmOpportunities', 'companyId', 'ALLOW'],
  ['crmOpportunities', 'contactId', 'ALLOW'],
  ['crmOpportunities', 'stage', 'ALLOW'],
  ['crmOpportunities', 'currency', 'ALLOW'],
  ['crmOpportunities', 'expectedCloseDate', 'ALLOW'],
  ['crmOpportunities', 'lifecycleVersion', 'ALLOW'],
  ['crmOpportunities', 'title', 'REDACT'],
  ['crmOpportunities', 'amountCents', 'REDACT'],
  ['crmLeads', 'id', 'ALLOW'],
  ['crmLeads', 'labels', 'ALLOW'],
  ['crmLeads', 'title', 'REDACT'],
  ['crmLeads', 'sourceMailSender', 'REDACT'],
  ['crmTasks', 'id', 'ALLOW'],
  ['crmTasks', 'status', 'ALLOW'],
  ['crmTasks', 'dueAt', 'ALLOW'],
  ['crmTasks', 'companyId', 'ALLOW'],
  ['crmTasks', 'opportunityId', 'ALLOW'],
  ['crmTasks', 'leadId', 'ALLOW'],
  ['crmTasks', 'subject', 'REDACT'],
  ['crmTasks', 'description', 'REDACT'],
  // These fields describe company operations, not named natural persons.
  // PII patterns inside the free text are still redacted by sanitize.ts.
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

const seed: SeedDefinition = defineSeed({
  name: '202612160002_seed_ai_privacy_policies',

  async run({ query }) {
    const existing = await query
      .selectFrom('aiPrivacyPolicies')
      .select(['collection', 'field', 'agentId', 'toolId'])
      .execute();
    const known = new Set(
      existing
        .filter((row) => row.agentId === null && row.toolId === null)
        .map((row) => `${row.collection}.${row.field}`),
    );
    const missing = DEFAULTS.filter(
      ([collection, field]) => !known.has(`${collection}.${field}`),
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
});

export default seed;
