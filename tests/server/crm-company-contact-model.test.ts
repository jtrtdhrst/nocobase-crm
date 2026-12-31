// @vitest-environment node
import { randomUUID } from 'node:crypto';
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
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': key,
  },
  body: JSON.stringify(body),
});
const patch = (body: unknown, key = idempotencyKey()) => ({
  method: 'PATCH',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': key,
  },
  body: JSON.stringify(body),
});
const get = () => ({
  method: 'GET',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createdId(
  session: Session,
  path: string,
  body: unknown,
): Promise<string> {
  const response = await session.fetch(path, json(body));
  expect(
    response.status,
    `${path} answered ${await response.clone().text()}`,
  ).toBe(200);
  const payload = (await response.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const id = payload.data.record?.id ?? payload.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createCompany(session: Session, name: string): Promise<string> {
  return createdId(session, '/crmCompanies/create', { name });
}

async function createContact(
  session: Session,
  values: Record<string, unknown>,
): Promise<string> {
  return createdId(session, '/crmContacts/create', values);
}

test(
  'company email is gone from the model while contact email stays',
  { timeout: 180_000 },
  async ({ testApp }) => {
    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

    const withEmail = await admin.fetch(
      '/crmCompanies/create',
      json({ name: 'Company with email', email: 'office@example.test' }),
    );
    expect(withEmail.status).toBe(400);

    const companyId = await createCompany(admin, 'No email company');
    const companyList = await admin.fetch('/crmCompanies/findMany', json({}));
    expect(companyList.status).toBe(200);
    const companies = (
      (await companyList.json()) as { data: Array<Record<string, unknown>> }
    ).data;
    const company = companies.find((row) => row.id === companyId);
    expect(company).toBeDefined();
    expect(company).not.toHaveProperty('email');

    const updateEmail = await admin.fetch(
      `/crmCompanies/${companyId}`,
      patch({ values: { email: 'changed@example.test' } }),
    );
    expect(updateEmail.status).toBe(400);
    // The generic company write is not registered at all.
    const genericWrite = await admin.fetch(
      '/crmCompanies/updateOne',
      json({ filter: { id: companyId }, values: { email: 'x@y.test' } }),
    );
    expect(genericWrite.status).toBe(404);

    // A person's email is still a contact field, editable and readable.
    const contactId = await createContact(admin, {
      companyId,
      firstName: 'Jan',
      lastName: 'Email',
      email: 'jan@example.test',
    });
    const contactUpdate = await admin.fetch(
      '/crmContacts/updateOne',
      json({
        filter: { id: contactId },
        values: { email: 'jan.changed@example.test' },
      }),
    );
    expect(contactUpdate.status).toBe(200);

    const profile = await admin.fetch(
      `/crmCustomers/company/${companyId}/360`,
      get(),
    );
    expect(profile.status).toBe(200);
    const body = (await profile.json()) as {
      data: {
        customer: {
          company: Record<string, unknown>;
          contacts: Array<Record<string, unknown>>;
        };
      };
    };
    expect(body.data.customer.company).not.toHaveProperty('email');
    expect(body.data.customer.contacts).toEqual([
      expect.objectContaining({
        id: contactId,
        email: 'jan.changed@example.test',
      }),
    ]);

    // A private person without a company keeps their own email.
    const privateId = await createContact(admin, {
      firstName: 'Private',
      lastName: 'Person',
      email: 'private@example.test',
    });
    const privateProfile = await admin.fetch(
      `/crmCustomers/contact/${privateId}/360`,
      get(),
    );
    expect(privateProfile.status).toBe(200);
    const privateBody = (await privateProfile.json()) as {
      data: { customer: { contact: Record<string, unknown> } };
    };
    expect(privateBody.data.customer.contact).toMatchObject({
      id: privateId,
      email: 'private@example.test',
      companyId: null,
    });
  },
);

test(
  'a scoped role sees only its contacts in Company 360 and never the review queue',
  { timeout: 180_000 },
  async ({ app, connection, testApp }) => {
    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    const permissionSetKey = `crm-company-preview-${randomUUID().slice(0, 8)}`;
    const own = 'recordsIOwn';
    await app.container.resolve(authorizationToken).permissionSets.create({
      key: permissionSetKey,
      grants: [
        {
          resource: { type: 'composite', id: 'crm.companies' },
          actions: [
            {
              action: 'view',
              policy: { type: 'composite', scopes: { companies: own } },
            },
            {
              action: 'create',
              policy: { type: 'composite', scopes: { companies: own } },
            },
          ],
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
          resource: { type: 'composite', id: 'crm.customers' },
          actions: [
            {
              action: 'view',
              policy: {
                type: 'composite',
                scopes: {
                  companies: own,
                  contacts: own,
                  opportunities: own,
                  leads: own,
                  tasks: own,
                  timeEntries: own,
                  transitions: own,
                  notes: own,
                  matters: own,
                  attachments: own,
                },
              },
            },
          ],
        },
      ],
    });
    const username = `companypreview${Date.now()}`;
    const response = await admin.fetch(
      '/users',
      json({
        name: username,
        username,
        email: `${username}@example.test`,
        password: 'Company-contact-test-123!',
        roleScopes: { app: ['member', permissionSetKey] },
      }),
    );
    expect(response.status).toBe(201);
    const scoped = await signIn(testApp, {
      username,
      password: 'Company-contact-test-123!',
    });

    // The scoped person owns the company and one contact; the administrator
    // adds a second person to the same company, which stays outside that scope.
    const companyId = await createCompany(scoped, 'Scoped company');
    const ownContactId = await createContact(scoped, {
      companyId,
      firstName: 'Visible',
      lastName: 'Person',
      email: 'visible@example.test',
    });
    const hiddenContactId = await createContact(admin, {
      companyId,
      firstName: 'Hidden',
      lastName: 'Person',
      email: 'hidden@example.test',
    });

    const profile = await scoped.fetch(
      `/crmCustomers/company/${companyId}/360`,
      get(),
    );
    expect(profile.status).toBe(200);
    const profileText = await profile.text();
    expect(profileText).not.toContain('hidden@example.test');
    expect(profileText).not.toContain(hiddenContactId);
    const profileBody = JSON.parse(profileText) as {
      data: { customer: { contacts: Array<{ id: string }> } };
    };
    expect(profileBody.data.customer.contacts.map((row) => row.id)).toEqual([
      ownContactId,
    ]);

    // The review queue belongs to an explicit administrative grant.
    expect(
      (await scoped.fetch('/crmCompanyEmailMigrationReview/list', get()))
        .status,
    ).toBe(403);

    // A legacy row is resolved by the administrator, with its trail kept.
    const contactForReview = await createContact(admin, {
      companyId,
      firstName: 'Legacy',
      lastName: 'Owner',
    });
    const contactWithEmail = await createContact(admin, {
      companyId,
      firstName: 'Already',
      lastName: 'Emailed',
      email: 'kept@example.test',
    });
    const reviewId = randomUUID();
    const conflictReviewId = randomUUID();
    const outdatedReviewId = randomUUID();
    await connection.query
      .insertInto('crmCompanyEmailMigrationReview')
      .values([
        {
          id: reviewId,
          companyId,
          companyName: 'Scoped company',
          legacyEmail: 'legacy@example.test',
          status: 'pending',
          createdAt: new Date(),
        },
        {
          id: conflictReviewId,
          companyId,
          companyName: 'Scoped company',
          legacyEmail: 'other-legacy@example.test',
          status: 'pending',
          createdAt: new Date(),
        },
        {
          id: outdatedReviewId,
          companyId,
          companyName: 'Scoped company',
          legacyEmail: 'outdated@example.test',
          status: 'pending',
          createdAt: new Date(),
        },
      ])
      .execute();

    const list = await admin.fetch(
      '/crmCompanyEmailMigrationReview/list',
      get(),
    );
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as {
      data: Array<Record<string, unknown>>;
    };
    expect(listBody.data.map((row) => row.id)).toEqual(
      expect.arrayContaining([reviewId, conflictReviewId]),
    );

    const resolved = await admin.fetch(
      `/crmCompanyEmailMigrationReview/${reviewId}/resolve`,
      json({ action: 'assign', contactId: contactForReview }),
    );
    expect(resolved.status).toBe(200);
    const contactRows = await admin.fetch('/crmContacts/findMany', json({}));
    const contacts = (
      (await contactRows.json()) as {
        data: Array<{ id: string; email?: string | null }>;
      }
    ).data;
    expect(contacts.find((row) => row.id === contactForReview)?.email).toBe(
      'legacy@example.test',
    );
    // A contact with a different email is never overwritten.
    const conflict = await admin.fetch(
      `/crmCompanyEmailMigrationReview/${conflictReviewId}/resolve`,
      json({ action: 'assign', contactId: contactWithEmail }),
    );
    expect(conflict.status).toBe(409);
    // An address that no longer belongs to anyone is marked outdated, and the
    // decision stays in the row.
    const outdated = await admin.fetch(
      `/crmCompanyEmailMigrationReview/${outdatedReviewId}/resolve`,
      json({ action: 'outdated', note: 'The mailbox no longer exists.' }),
    );
    expect(outdated.status).toBe(200);
    const outdatedRow = await connection.query
      .selectFrom('crmCompanyEmailMigrationReview')
      .select(['status', 'resolutionContactId', 'resolvedBy', 'decisionNote'])
      .where('id', '=', outdatedReviewId)
      .executeTakeFirstOrThrow();
    expect(outdatedRow).toMatchObject({
      status: 'outdated',
      resolutionContactId: null,
      decisionNote: 'The mailbox no longer exists.',
    });
    expect(outdatedRow.resolvedBy).toBeTruthy();
    // Resolving twice is refused.
    const twice = await admin.fetch(
      `/crmCompanyEmailMigrationReview/${reviewId}/resolve`,
      json({ action: 'outdated' }),
    );
    expect(twice.status).toBe(400);
  },
);

test(
  'a project is created only from a won opportunity and is opened again on repeat',
  { timeout: 180_000 },
  async ({ testApp }) => {
    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    // More than a hundred unrelated clients exist before this project's own
    // company and contact, so a fixed first-100 page would miss them.
    for (let index = 0; index < 105; index += 1) {
      await createCompany(admin, `Filler company ${index}`);
      await createContact(admin, {
        firstName: 'Filler',
        lastName: `Contact ${index}`,
      });
    }
    const companyId = await createCompany(admin, 'Project company');
    const contactId = await createContact(admin, {
      companyId,
      firstName: 'Project',
      lastName: 'Contact',
    });
    const opportunityId = await createdId(admin, '/crmOpportunities/create', {
      title: 'Winning deal',
      companyId,
      contactId,
      amountCents: 100000,
    });
    const versionOf = async (id: string): Promise<number> => {
      const response = await admin.fetch(
        '/crmOpportunities/findMany',
        json({}),
      );
      expect(response.status).toBe(200);
      const rows = (
        (await response.json()) as {
          data: Array<{ id: string; lifecycleVersion: number }>;
        }
      ).data;
      return rows.find((row) => row.id === id)?.lifecycleVersion ?? 0;
    };
    const fire = async (
      id: string,
      transition: string,
      expectVersion: number,
    ): Promise<number> => {
      const response = await admin.fetch(
        `/crmOpportunities/${id}/fire`,
        json({ transition, expectVersion }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: { version?: number; record?: { lifecycleVersion?: number } };
      };
      return body.data.version ?? body.data.record?.lifecycleVersion ?? 0;
    };

    // Before Won the action has nothing to select and no project is possible.
    const beforeWon = await admin.fetch(
      `/crmCompanies/${companyId}/wonOpportunities`,
      get(),
    );
    expect(beforeWon.status).toBe(200);
    expect(((await beforeWon.json()) as { data: unknown[] }).data).toEqual([]);
    const refused = await admin.fetch(
      `/crmOpportunities/${opportunityId}/project`,
      json({}),
    );
    expect(refused.status).toBe(400);

    const qualified = await fire(
      opportunityId,
      'qualify',
      await versionOf(opportunityId),
    );
    const proposed = await fire(opportunityId, 'propose', qualified);
    const negotiated = await fire(opportunityId, 'negotiate', proposed);
    await fire(opportunityId, 'win', negotiated);

    const won = await admin.fetch(
      `/crmCompanies/${companyId}/wonOpportunities`,
      get(),
    );
    expect(won.status).toBe(200);
    const wonRows = (
      (await won.json()) as {
        data: Array<{ id: string; projectId: string | null }>;
      }
    ).data;
    // Winning already opens the delivery project in the funnel, so the row
    // carries it before any explicit project action.
    expect(wonRows).toEqual([
      expect.objectContaining({
        id: opportunityId,
        projectId: expect.any(String),
      }),
    ]);
    const projectId = wonRows[0]?.projectId as string;

    // The explicit action stays idempotent: it returns the funnel's project.
    const created = await admin.fetch(
      `/crmOpportunities/${opportunityId}/project`,
      json({}),
    );
    expect(created.status).toBe(200);
    const project = (
      (await created.json()) as { data: { id: string; created: boolean } }
    ).data;
    expect(project).toEqual({ id: projectId, created: false });
    const repeated = await admin.fetch(
      `/crmOpportunities/${opportunityId}/project`,
      json({}),
    );
    expect(repeated.status).toBe(200);
    expect(
      ((await repeated.json()) as { data: { id: string; created: boolean } })
        .data,
    ).toEqual({ id: project.id, created: false });

    const afterWon = await admin.fetch(
      `/crmCompanies/${companyId}/wonOpportunities`,
      get(),
    );
    expect(
      (
        (await afterWon.json()) as {
          data: Array<{ id: string; projectId: string | null }>;
        }
      ).data,
    ).toEqual([
      expect.objectContaining({ id: opportunityId, projectId: project.id }),
    ]);

    const projectRead = await admin.fetch(`/crmProjects/${project.id}`, get());
    expect(projectRead.status).toBe(200);
    expect(
      ((await projectRead.json()) as { data: Record<string, unknown> }).data,
    ).toMatchObject({
      id: project.id,
      sourceOpportunityId: opportunityId,
      companyId,
      status: 'planned',
    });

    // The list carries the contact names a project row needs for its client,
    // so a project linked only to a contact shows that person, not a dash.
    const projectList = await admin.fetch('/crmProjects/list', get());
    expect(projectList.status).toBe(200);
    const projectListBody = (await projectList.json()) as {
      data: {
        projects: Array<Record<string, unknown>>;
        companies: Array<Record<string, unknown>>;
        contacts: Array<Record<string, unknown>>;
      };
    };
    expect(projectListBody.data.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: project.id, contactId }),
      ]),
    );
    // Only the clients referenced by the returned projects are listed.
    expect(projectListBody.data.companies).toEqual([
      expect.objectContaining({ id: companyId, name: 'Project company' }),
    ]);
    expect(projectListBody.data.contacts).toEqual([
      expect.objectContaining({
        id: contactId,
        firstName: 'Project',
        lastName: 'Contact',
      }),
    ]);

    // A lost or still active opportunity never produces a project.
    const activeId = await createdId(admin, '/crmOpportunities/create', {
      title: 'Active deal',
      companyId,
    });
    const activeProject = await admin.fetch(
      `/crmOpportunities/${activeId}/project`,
      json({}),
    );
    expect(activeProject.status).toBe(400);
    const lostId = await createdId(admin, '/crmOpportunities/create', {
      title: 'Lost deal',
      companyId,
    });
    const lost = await admin.fetch(
      `/crmOpportunities/${lostId}/fire`,
      json({ transition: 'lose', expectVersion: await versionOf(lostId) }),
    );
    expect(lost.status).toBe(200);
    const lostProject = await admin.fetch(
      `/crmOpportunities/${lostId}/project`,
      json({}),
    );
    expect(lostProject.status).toBe(400);

    // A member without the Projects grant cannot read or create one.
    const username = `projectdenied${Date.now()}`;
    const userResponse = await admin.fetch(
      '/users',
      json({
        name: username,
        username,
        email: `${username}@example.test`,
        password: 'Company-contact-test-123!',
        roleScopes: { app: ['member'] },
      }),
    );
    expect(userResponse.status).toBe(201);
    const member = await signIn(testApp, {
      username,
      password: 'Company-contact-test-123!',
    });
    expect(
      (await member.fetch(`/crmCompanies/${companyId}/wonOpportunities`, get()))
        .status,
    ).toBe(403);
    expect(
      (
        await member.fetch(
          `/crmOpportunities/${opportunityId}/project`,
          json({}),
        )
      ).status,
    ).toBe(403);
    expect(
      (await member.fetch(`/crmProjects/${project.id}`, get())).status,
    ).toBe(403);
  },
);
