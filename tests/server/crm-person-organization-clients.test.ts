import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const idempotencyKey = () => `${Date.now()}.${randomUUID()}`;
const headers = (key = idempotencyKey()) => ({
  'content-type': 'application/json',
  origin: 'http://localhost',
  'Idempotency-Key': key,
});
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: headers(key),
  body: JSON.stringify(body),
});
const get = () => ({
  method: 'GET',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

interface CreatedBody {
  data: { id?: string; record?: { id?: string } };
}

const createdId = (body: CreatedBody): string => {
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
};

async function createCompany(
  session: Session,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const response = await session.fetch(
    '/crmCompanies/create',
    json({
      name: `Company ${Date.now()} ${randomUUID().slice(0, 8)}`,
      ...extra,
    }),
  );
  expect(response.status).toBe(200);
  return createdId((await response.json()) as CreatedBody);
}

async function createContact(
  session: Session,
  values: Record<string, unknown>,
): Promise<string> {
  const response = await session.fetch('/crmContacts/create', json(values));
  expect(response.status).toBe(200);
  return createdId((await response.json()) as CreatedBody);
}

async function createLead(
  session: Session,
  values: Record<string, unknown>,
  key = idempotencyKey(),
): Promise<string> {
  const response = await session.fetch(
    '/crmLeads/create',
    json({ labels: [], ...values }, key),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: { id: string } }).data.id;
}

async function findRows<T>(
  session: Session,
  repository: string,
  filter: Record<string, unknown>,
): Promise<T[]> {
  const response = await session.fetch(
    `/${repository}/findMany`,
    json({ filter }),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: T[] }).data;
}

async function createUser(
  session: Session,
  username: string,
  roleScopes: Record<string, string[]>,
): Promise<void> {
  const response = await session.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Person-client-test-123!',
      roleScopes,
    }),
  );
  expect(response.status).toBe(201);
}

test('person-only and organization clients convert independently', async ({
  testApp,
}) => {
  const anonymous = await testApp.request(
    '/crmContacts/create',
    json({ firstName: 'Anon', lastName: 'Person' }),
  );
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  // Optional Polish identifiers are normalized to digits and unique.
  const companyId = await createCompany(admin, {
    nip: '526 104 0828',
    regon: '012345678',
    krs: '0000123456',
    legalForm: 'sp. z o.o.',
  });
  const [company] = await findRows<Record<string, unknown>>(
    admin,
    'crmCompanies',
    {
      id: companyId,
    },
  );
  expect(company).toMatchObject({
    nip: '5261040828',
    regon: '012345678',
    krs: '0000123456',
    legalForm: 'sp. z o.o.',
  });
  const duplicateNip = await admin.fetch(
    '/crmCompanies/create',
    json({ name: 'Duplicate NIP company', nip: '5261040828' }),
  );
  expect(duplicateNip.status).toBe(409);
  const invalidNip = await admin.fetch(
    '/crmCompanies/create',
    json({ name: 'Invalid NIP company', nip: '123' }),
  );
  expect(invalidNip.status).toBe(400);

  // A standalone person needs no artificial company record.
  const personId = await createContact(admin, {
    firstName: 'Jan',
    lastName: 'Kowalski',
    email: 'jan.kowalski@example.test',
  });
  const [person] = await findRows<Record<string, unknown>>(
    admin,
    'crmContacts',
    {
      id: personId,
    },
  );
  expect(person?.companyId ?? null).toBeNull();

  const orgContactId = await createContact(admin, {
    companyId,
    firstName: 'Ada',
    lastName: 'Nowak',
  });

  // B2C lead: intake record, person-only client relationship, conversion.
  const b2cLeadId = await createLead(admin, {
    title: `Contract review ${Date.now()}`,
    contactId: personId,
    intakeSource: 'phone',
    intakeSummary: 'Asked about a contract review.',
    requestedOutcome: 'Draft the agreement.',
  });
  const [b2cLead] = await findRows<Record<string, unknown>>(admin, 'crmLeads', {
    id: b2cLeadId,
  });
  expect(b2cLead).toMatchObject({
    companyId: null,
    contactId: personId,
    intakeSource: 'phone',
    intakeSummary: 'Asked about a contract review.',
    requestedOutcome: 'Draft the agreement.',
    prospectStatus: 'new',
  });
  const leadRelationships = await findRows<Record<string, unknown>>(
    admin,
    'crmClientRelationships',
    { leadId: b2cLeadId },
  );
  expect(leadRelationships).toHaveLength(1);
  expect(leadRelationships[0]).toMatchObject({
    contactId: personId,
    partyRole: 'client',
  });
  expect(leadRelationships[0]?.companyId ?? null).toBeNull();

  // Prospect status moves independently of any later pipeline stage.
  const qualified = await admin.fetch(
    `/crmLeads/${b2cLeadId}/update`,
    json({ prospectStatus: 'qualified' }),
  );
  expect(qualified.status).toBe(200);

  const convert = await admin.fetch(`/crmLeads/${b2cLeadId}/convert`, {
    method: 'POST',
    headers: headers(),
  });
  expect(convert.status).toBe(200);
  const converted = (await convert.json()) as {
    data: { leadId: string; opportunityId: string };
  };
  const [opportunity] = await findRows<Record<string, unknown>>(
    admin,
    'crmOpportunities',
    { id: converted.data.opportunityId },
  );
  expect(opportunity).toMatchObject({
    contactId: personId,
    stage: 'new',
  });
  expect(opportunity?.companyId ?? null).toBeNull();
  const [convertedLead] = await findRows<Record<string, unknown>>(
    admin,
    'crmLeads',
    { id: b2cLeadId },
  );
  expect(convertedLead?.prospectStatus).toBe('converted');
  const opportunityRelationships = await findRows<Record<string, unknown>>(
    admin,
    'crmClientRelationships',
    { opportunityId: converted.data.opportunityId },
  );
  expect(opportunityRelationships).toHaveLength(1);
  expect(opportunityRelationships[0]).toMatchObject({
    contactId: personId,
    partyRole: 'client',
  });

  const duplicateConvert = await admin.fetch(`/crmLeads/${b2cLeadId}/convert`, {
    method: 'POST',
    headers: headers(),
  });
  expect(duplicateConvert.status).toBe(409);
  const lockedStatus = await admin.fetch(
    `/crmLeads/${b2cLeadId}/update`,
    json({ prospectStatus: 'new' }),
  );
  expect(lockedStatus.status).toBe(400);

  // Activity on the person-only opportunity keeps the person, no company.
  const activity = await admin.fetch(
    `/crmOpportunities/${converted.data.opportunityId}/activities`,
    json({ subject: 'Call Jan about the draft' }),
  );
  expect(activity.status).toBe(200);
  const activityTasks = await findRows<Record<string, unknown>>(
    admin,
    'crmTasks',
    { opportunityId: converted.data.opportunityId },
  );
  expect(activityTasks).toHaveLength(1);
  expect(activityTasks[0]?.contactId).toBe(personId);
  expect(activityTasks[0]?.companyId ?? null).toBeNull();

  // B2B lead still converts with its organization and contact.
  const b2bLeadId = await createLead(admin, {
    title: `B2B review ${Date.now()}`,
    companyId,
    contactId: orgContactId,
  });
  const b2bTask = await admin.fetch(
    `/crmLeads/${b2bLeadId}/createTask`,
    json({ subject: 'Prepare B2B follow-up' }),
  );
  expect(b2bTask.status).toBe(200);
  const b2bQualified = await admin.fetch(
    `/crmLeads/${b2bLeadId}/update`,
    json({ prospectStatus: 'qualified' }),
  );
  expect(b2bQualified.status).toBe(200);
  const b2bConvert = await admin.fetch(`/crmLeads/${b2bLeadId}/convert`, {
    method: 'POST',
    headers: headers(),
  });
  expect(b2bConvert.status).toBe(200);
  const b2bConverted = (await b2bConvert.json()) as {
    data: { opportunityId: string };
  };
  const [b2bOpportunity] = await findRows<Record<string, unknown>>(
    admin,
    'crmOpportunities',
    { id: b2bConverted.data.opportunityId },
  );
  expect(b2bOpportunity).toMatchObject({ companyId, contactId: orgContactId });

  // Lead task on a person-only lead carries the contact downstream.
  const personLeadId = await createLead(admin, {
    title: `Person task lead ${Date.now()}`,
    contactId: personId,
  });
  const personTask = await admin.fetch(
    `/crmLeads/${personLeadId}/createTask`,
    json({ subject: 'Ring Jan' }),
  );
  expect(personTask.status).toBe(200);
  const personTasks = await findRows<Record<string, unknown>>(
    admin,
    'crmTasks',
    {
      leadId: personLeadId,
    },
  );
  expect(personTasks).toHaveLength(1);
  expect(personTasks[0]?.contactId).toBe(personId);
  expect(personTasks[0]?.companyId ?? null).toBeNull();

  // A lead with neither a person nor an organization cannot convert.
  const bareLeadId = await createLead(admin, {
    title: `Bare lead ${Date.now()}`,
  });
  const bareQualified = await admin.fetch(
    `/crmLeads/${bareLeadId}/update`,
    json({ prospectStatus: 'qualified' }),
  );
  expect(bareQualified.status).toBe(200);
  const bareConvert = await admin.fetch(`/crmLeads/${bareLeadId}/convert`, {
    method: 'POST',
    headers: headers(),
  });
  expect(bareConvert.status).toBe(400);

  // Direct person-only opportunity creation works; neither party does not.
  const direct = await admin.fetch(
    '/crmOpportunities/create',
    json({ title: 'Direct person deal', contactId: personId }),
  );
  expect(direct.status).toBe(200);
  const neither = await admin.fetch(
    '/crmOpportunities/create',
    json({ title: 'Party-less deal' }),
  );
  expect(neither.status).toBe(400);

  // Concurrent conversions produce exactly one opportunity.
  const raceTitle = `Race lead ${Date.now()}`;
  const raceLeadId = await createLead(admin, {
    title: raceTitle,
    contactId: personId,
  });
  const raceQualified = await admin.fetch(
    `/crmLeads/${raceLeadId}/update`,
    json({ prospectStatus: 'qualified' }),
  );
  expect(raceQualified.status).toBe(200);
  const [first, second] = await Promise.all([
    admin.fetch(`/crmLeads/${raceLeadId}/convert`, {
      method: 'POST',
      headers: headers(),
    }),
    admin.fetch(`/crmLeads/${raceLeadId}/convert`, {
      method: 'POST',
      headers: headers(),
    }),
  ]);
  expect([first.status, second.status].sort()).toEqual([200, 409]);
  const raceOpportunities = await findRows<unknown>(admin, 'crmOpportunities', {
    title: raceTitle,
  });
  expect(raceOpportunities).toHaveLength(1);

  // Other parties are registered once, however often they are submitted.
  const otherLeadId = await createLead(admin, {
    title: `Other party lead ${Date.now()}`,
    companyId,
  });
  const relationshipBody = {
    leadId: otherLeadId,
    contactId: personId,
    partyRole: 'other_party',
  };
  const firstRelationship = await admin.fetch(
    '/crmClientRelationships/create',
    json(relationshipBody),
  );
  expect(firstRelationship.status).toBe(200);
  const firstRelationshipId = (
    (await firstRelationship.json()) as { data: { id: string } }
  ).data.id;
  const repeatedRelationship = await admin.fetch(
    '/crmClientRelationships/create',
    json(relationshipBody),
  );
  expect(repeatedRelationship.status).toBe(200);
  expect(
    ((await repeatedRelationship.json()) as { data: { id: string } }).data.id,
  ).toBe(firstRelationshipId);
  const otherRelationships = await findRows<Record<string, unknown>>(
    admin,
    'crmClientRelationships',
    { leadId: otherLeadId },
  );
  expect(otherRelationships).toHaveLength(2);
  expect(otherRelationships.map((row) => row.partyRole).sort()).toEqual([
    'client',
    'other_party',
  ]);

  // Foreign parties and subjects are rejected, never stored.
  const foreignParty = await admin.fetch(
    '/crmClientRelationships/create',
    json({
      leadId: otherLeadId,
      contactId: randomUUID(),
      partyRole: 'other_party',
    }),
  );
  expect(foreignParty.status).toBe(403);
  const foreignSubject = await admin.fetch(
    '/crmClientRelationships/create',
    json({
      leadId: randomUUID(),
      contactId: personId,
      partyRole: 'other_party',
    }),
  );
  expect(foreignSubject.status).toBe(403);
  const bothSubjects = await admin.fetch(
    '/crmClientRelationships/create',
    json({
      leadId: otherLeadId,
      opportunityId: converted.data.opportunityId,
      contactId: personId,
      partyRole: 'other_party',
    }),
  );
  expect(bothSubjects.status).toBe(400);

  // Task creation accepts a standalone contact and rejects a mismatched one.
  const personTaskCreate = await admin.fetch(
    '/crmTasks/create',
    json({ subject: 'Standalone person task', contactId: personId }),
  );
  expect(personTaskCreate.status).toBe(200);
  // orgContact belongs to company, so pairing it with another company fails.
  const otherCompanyId = await createCompany(admin);
  const mismatched = await admin.fetch(
    '/crmTasks/create',
    json({
      subject: 'Mismatched company task',
      companyId: otherCompanyId,
      contactId: orgContactId,
    }),
  );
  expect(mismatched.status).toBe(403);
});

test('scoped users cannot use other people\u2019s clients', async ({
  app,
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const adminPersonId = await createContact(admin, {
    firstName: 'Admin',
    lastName: 'Person',
  });
  const own = 'recordsIOwn';
  await app.container.resolve(authorizationToken).permissionSets.create({
    key: 'crm-own-clients',
    grants: [
      {
        resource: { type: 'composite', id: 'crm.companies' },
        actions: ['view', 'create'].map((action) => ({
          action,
          policy: { type: 'composite', scopes: { companies: own } },
        })),
      },
      {
        resource: { type: 'composite', id: 'crm.contacts' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { contacts: own } },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: { contacts: own, companies: own },
            },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.leads' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { leads: own } },
          },
          {
            action: 'viewRelated',
            policy: {
              type: 'composite',
              scopes: {
                leads: own,
                companies: own,
                contacts: own,
                clientRelationships: own,
                tasks: own,
              },
            },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: {
                leads: own,
                companies: own,
                contacts: own,
                clientRelationships: own,
              },
            },
          },
          {
            action: 'edit',
            policy: {
              type: 'composite',
              scopes: {
                leads: own,
                companies: own,
                contacts: own,
                clientRelationships: own,
              },
            },
          },
          {
            action: 'convert',
            policy: { type: 'composite', scopes: { leads: own } },
          },
          {
            action: 'linkTask',
            policy: {
              type: 'composite',
              scopes: { leads: own, tasks: own },
            },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.opportunities' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { opportunities: own } },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: {
                opportunities: own,
                companies: own,
                contacts: own,
                clientRelationships: own,
              },
            },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.tasks' },
        actions: [
          {
            action: 'view',
            policy: { type: 'composite', scopes: { tasks: own } },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: {
                tasks: own,
                companies: own,
                contacts: own,
                opportunities: own,
              },
            },
          },
          {
            action: 'edit',
            policy: { type: 'composite', scopes: { tasks: own } },
          },
        ],
      },
      {
        resource: { type: 'composite', id: 'crm.clientRelationships' },
        actions: [
          {
            action: 'view',
            policy: {
              type: 'composite',
              scopes: { clientRelationships: own },
            },
          },
          {
            action: 'create',
            policy: {
              type: 'composite',
              scopes: {
                clientRelationships: own,
                leads: own,
                opportunities: own,
                companies: own,
                contacts: own,
              },
            },
          },
          {
            action: 'edit',
            policy: {
              type: 'composite',
              scopes: { clientRelationships: own },
            },
          },
          {
            action: 'delete',
            policy: {
              type: 'composite',
              scopes: { clientRelationships: own },
            },
          },
        ],
      },
    ],
  });

  const username = `ownclient${Date.now()}`;
  await createUser(admin, username, {
    app: ['member', 'crm-own-clients'],
  });
  const writer = await signIn(testApp, {
    username,
    password: 'Person-client-test-123!',
  });

  const ownPersonId = await createContact(writer, {
    firstName: 'Own',
    lastName: 'Person',
  });
  const ownLeadId = await createLead(writer, {
    title: 'Own person lead',
    contactId: ownPersonId,
  });

  // The admin's person is foreign to this scope: referencing it by id is
  // refused on every write path, exactly like a missing record.
  const foreignLead = await writer.fetch(
    '/crmLeads/create',
    json({
      title: 'Foreign person lead',
      contactId: adminPersonId,
      labels: [],
    }),
  );
  expect(foreignLead.status).toBe(403);

  const foreignRelationship = await writer.fetch(
    '/crmClientRelationships/create',
    json({
      leadId: ownLeadId,
      contactId: adminPersonId,
      partyRole: 'other_party',
    }),
  );
  expect(foreignRelationship.status).toBe(403);

  const foreignTask = await writer.fetch(
    '/crmTasks/create',
    json({ subject: 'Foreign person task', contactId: adminPersonId }),
  );
  expect(foreignTask.status).toBe(403);

  const adminLeadId = await createLead(admin, {
    title: 'Admin person lead',
    contactId: adminPersonId,
  });
  const foreignConvert = await writer.fetch(
    `/crmLeads/${adminLeadId}/convert`,
    { method: 'POST', headers: headers() },
  );
  expect(foreignConvert.status).toBe(403);

  // A role without CRM grants gets nothing, standalone persons included.
  const plainUsername = `plainmember${Date.now()}`;
  await createUser(admin, plainUsername, { app: ['member'] });
  const plain = await signIn(testApp, {
    username: plainUsername,
    password: 'Person-client-test-123!',
  });
  const plainCreate = await plain.fetch(
    '/crmContacts/create',
    json({ firstName: 'No', lastName: 'Grant' }),
  );
  expect(plainCreate.status).toBe(403);
  const plainRelationships = await plain.fetch(
    '/crmClientRelationships/findMany',
    json({}),
  );
  expect(plainRelationships.status).toBe(403);
  const plainOptions = await plain.fetch(
    '/crmLeads/options?purpose=create',
    get(),
  );
  expect(plainOptions.status).toBe(403);
});
