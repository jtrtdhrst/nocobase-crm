import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { MigrationSource } from '@nocobase/db';
import { describeMigration } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

const sources: readonly MigrationSource[] = [
  {
    packageName: 'crm-test',
    directory: path.resolve(
      import.meta.dirname,
      '../../database/main/migrations',
    ),
  },
];

const COMPANY_ID = 'company-before';
const CONTACT_ID = 'contact-before';
const OPPORTUNITY_ID = 'opportunity-before';
const CONVERTED_LEAD_ID = 'lead-converted-before';
const OPEN_LEAD_ID = 'lead-open-before';

describeMigration('202612150002_crm_person_and_organization_clients', {
  sources,
  // Rows that exist before this migration runs: the upgrade must retain
  // them and backfill their client relationships.
  before: async ({ connection }) => {
    const now = new Date();
    await connection.query
      .insertInto('crmCompanies')
      .values({ id: COMPANY_ID, name: 'Before Sp. z o.o.', ownerId: 'user-1' })
      .execute();
    await connection.query
      .insertInto('crmContacts')
      .values({
        id: CONTACT_ID,
        companyId: COMPANY_ID,
        firstName: 'Ada',
        lastName: 'Nowak',
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmOpportunities')
      .values({
        id: OPPORTUNITY_ID,
        companyId: COMPANY_ID,
        contactId: CONTACT_ID,
        title: 'Retained deal',
        currency: 'PLN',
        stage: 'new',
        statusChangedAt: now,
        lifecycleVersion: 0,
        ownerId: 'user-1',
      })
      .execute();
    await connection.query
      .insertInto('crmLeads')
      .values({
        id: CONVERTED_LEAD_ID,
        title: 'Converted before',
        companyId: COMPANY_ID,
        contactId: CONTACT_ID,
        labels: [],
        ownerId: 'user-1',
        convertedOpportunityId: OPPORTUNITY_ID,
        convertedAt: now,
      })
      .execute();
    await connection.query
      .insertInto('crmLeads')
      .values({
        id: OPEN_LEAD_ID,
        title: 'Open before',
        companyId: COMPANY_ID,
        labels: [],
        ownerId: 'user-1',
      })
      .execute();
  },
  up: async ({ connection, expectCollection }) => {
    const companies = await expectCollection('crmCompanies').toExist();
    expect(Object.keys(companies.fields)).toEqual(
      expect.arrayContaining(['nip', 'regon', 'krs', 'legalForm']),
    );
    await expectCollection('crmCompanies').toHaveField('nip', {
      nullable: true,
    });
    await expectCollection('crmCompanies').toHaveIndex(['nip'], {
      unique: true,
    });

    const contacts = await expectCollection('crmContacts').toExist();
    expect(contacts.fields.companyId?.nullable).toBe(true);

    const opportunities =
      await expectCollection('crmOpportunities').toExist();
    expect(opportunities.fields.companyId?.nullable).toBe(true);

    const leads = await expectCollection('crmLeads').toExist();
    expect(Object.keys(leads.fields)).toEqual(
      expect.arrayContaining([
        'intakeSource',
        'intakeSummary',
        'requestedOutcome',
        'prospectStatus',
      ]),
    );
    expect(leads.fields.prospectStatus?.nullable).toBe(false);

    const relationships =
      await expectCollection('crmClientRelationships').toExist();
    expect(Object.keys(relationships.fields)).toEqual(
      expect.arrayContaining([
        'leadId',
        'opportunityId',
        'contactId',
        'companyId',
        'partyRole',
        'ownerId',
      ]),
    );
    await expectCollection('crmClientRelationships').toHaveForeignKey(
      ['contactId'],
      'crmContacts',
    );

    // Retained rows keep their links; prospect status derives from the
    // conversion that already happened.
    const retainedLeads = await connection.query
      .selectFrom('crmLeads')
      .select(['id', 'companyId', 'prospectStatus'])
      .execute();
    expect(retainedLeads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: CONVERTED_LEAD_ID,
          companyId: COMPANY_ID,
          prospectStatus: 'converted',
        }),
        expect.objectContaining({ id: OPEN_LEAD_ID, prospectStatus: 'new' }),
      ]),
    );
    const backfilled = await connection.query
      .selectFrom('crmClientRelationships')
      .select([
        'leadId',
        'opportunityId',
        'contactId',
        'companyId',
        'partyRole',
      ])
      .execute();
    expect(backfilled).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          opportunityId: OPPORTUNITY_ID,
          companyId: COMPANY_ID,
          contactId: CONTACT_ID,
          partyRole: 'client',
        }),
        expect.objectContaining({
          leadId: CONVERTED_LEAD_ID,
          companyId: COMPANY_ID,
          contactId: CONTACT_ID,
          partyRole: 'client',
        }),
        expect.objectContaining({
          leadId: OPEN_LEAD_ID,
          companyId: COMPANY_ID,
          partyRole: 'client',
        }),
      ]),
    );

    // Person-only records and Polish identifiers now fit the schema.
    const standaloneContactId = randomUUID();
    const personOpportunityId = randomUUID();
    const personLeadId = randomUUID();
    const identifiedCompanyId = randomUUID();
    try {
      await connection.query
        .insertInto('crmCompanies')
        .values({
          id: identifiedCompanyId,
          name: 'Identyfikowana Sp. z o.o.',
          nip: '5261040828',
          regon: '012345678',
          krs: '0000123456',
          legalForm: 'sp. z o.o.',
          ownerId: 'user-1',
        })
        .execute();
      await expect(
        connection.query
          .insertInto('crmCompanies')
          .values({
            id: randomUUID(),
            name: 'Duplicate NIP',
            nip: '5261040828',
            ownerId: 'user-1',
          })
          .execute(),
      ).rejects.toThrow();

      await connection.query
        .insertInto('crmContacts')
        .values({
          id: standaloneContactId,
          companyId: null,
          firstName: 'Jan',
          lastName: 'Kowalski',
          ownerId: 'user-1',
        })
        .execute();
      await connection.query
        .insertInto('crmOpportunities')
        .values({
          id: personOpportunityId,
          companyId: null,
          contactId: standaloneContactId,
          title: 'Person-only deal',
          currency: 'PLN',
          stage: 'new',
          statusChangedAt: new Date(),
          lifecycleVersion: 0,
          ownerId: 'user-1',
        })
        .execute();
      await connection.query
        .insertInto('crmLeads')
        .values({
          id: personLeadId,
          title: 'Person-only lead',
          contactId: standaloneContactId,
          labels: [],
          intakeSource: 'phone',
          intakeSummary: 'Asked about a contract review.',
          requestedOutcome: 'Draft the agreement.',
          prospectStatus: 'new',
          ownerId: 'user-1',
        })
        .execute();
      await connection.query
        .insertInto('crmClientRelationships')
        .values({
          id: randomUUID(),
          opportunityId: personOpportunityId,
          contactId: standaloneContactId,
          companyId: null,
          partyRole: 'other_party',
          ownerId: 'user-1',
        })
        .execute();

      await expect(
        connection.query
          .insertInto('crmClientRelationships')
          .values({
            id: randomUUID(),
            leadId: personLeadId,
            contactId: 'missing-contact',
            partyRole: 'client',
            ownerId: 'user-1',
          })
          .execute(),
      ).rejects.toThrow();
    } finally {
      // Leave the database exactly as the retained rows left it, so the
      // rollback below can restore the required company links.
      await connection.query
        .deleteFrom('crmClientRelationships')
        .where('opportunityId', '=', personOpportunityId)
        .execute();
      await connection.query
        .deleteFrom('crmLeads')
        .where('id', '=', personLeadId)
        .execute();
      await connection.query
        .deleteFrom('crmOpportunities')
        .where('id', '=', personOpportunityId)
        .execute();
      await connection.query
        .deleteFrom('crmContacts')
        .where('id', '=', standaloneContactId)
        .execute();
      await connection.query
        .deleteFrom('crmCompanies')
        .where('id', '=', identifiedCompanyId)
        .execute();
    }
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmClientRelationships').not.toExist();
    const companies = await expectCollection('crmCompanies').toExist();
    // `nip` stays: it belongs to the earlier company VAT lookup migration.
    expect(companies.fields).toHaveProperty('nip');
    expect(companies.fields).not.toHaveProperty('legalForm');
    const contacts = await expectCollection('crmContacts').toExist();
    expect(contacts.fields.companyId?.nullable).toBe(false);
    const opportunities =
      await expectCollection('crmOpportunities').toExist();
    expect(opportunities.fields.companyId?.nullable).toBe(false);
    const leads = await expectCollection('crmLeads').toExist();
    expect(leads.fields).not.toHaveProperty('prospectStatus');
    expect(leads.fields).not.toHaveProperty('intakeSummary');
  },
});
