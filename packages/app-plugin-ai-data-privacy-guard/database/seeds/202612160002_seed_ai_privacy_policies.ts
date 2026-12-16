import { defineSeed, type SeedDefinition } from '@nocobase/db';

/**
 * Default AI disclosure classification for the built-in CRM collections.
 * Only non-confidential identifiers and grouping values are ALLOWed; names,
 * contact data, addresses, amounts and free text are REDACTED for AI.
 * Administrators can change any row in System settings; the seed never
 * overwrites an existing policy table on replay.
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
];

const seed: SeedDefinition = defineSeed({
  name: '202612160002_seed_ai_privacy_policies',

  async run({ query }) {
    const existing = await query
      .selectFrom('aiPrivacyPolicies')
      .select('id')
      .limit(1)
      .execute();
    if (existing.length > 0) return;
    const now = new Date();
    await query
      .insertInto('aiPrivacyPolicies')
      .values(
        DEFAULTS.map(([collection, field, action]) => ({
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
