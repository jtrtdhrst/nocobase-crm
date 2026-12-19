/// <reference lib="dom" />
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';

// The DoD of the PM-21 request (docs/requests/PM-21-company-contact-model.md):
// an organization has no e-mail of its own, its people carry their addresses,
// the company preview starts a Lead and a Project only from a won Opportunity,
// and a legacy address is resolved through the administrative review queue.
// The migration itself (legacy rows in, addresses out or queued) runs against a
// real database in tests/database/crm-company-email-migration.test.ts: a fresh
// E2E database has no legacy rows to migrate, so this file covers the review
// surface that remains reachable.
const applicationUrl = process.env.APP_URL?.replace(/\/$/, '');
test.skip(
  !applicationUrl,
  'Set APP_URL to the isolated application started by pnpm test:e2e:app.',
);

const adminUsername =
  process.env.APP_USERNAME ?? process.env.E2E_USERNAME ?? 'nocobase';
const adminPassword =
  process.env.APP_PASSWORD ?? process.env.E2E_PASSWORD ?? 'admin123';

interface Credentials {
  readonly username: string;
  readonly password: string;
}

interface RecordRow {
  readonly id: string;
  readonly [field: string]: unknown;
}

interface PermissionGrant {
  readonly resource: { readonly type: string; readonly id: string };
  readonly actions: ReadonlyArray<{
    readonly action: string;
    readonly policy?: unknown;
  }>;
}

const adminCredentials: Credentials = {
  username: adminUsername,
  password: adminPassword,
};

function appPath(pathname: string): string {
  if (!applicationUrl) {
    throw new Error('APP_URL must be set for CRM company contact E2E tests.');
  }
  return `${applicationUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function apiPath(pathname: string): string {
  return appPath(`/api${pathname.startsWith('/') ? pathname : `/${pathname}`}`);
}

function apiOrigin(): string {
  return new URL(appPath('/')).origin;
}

/** Headers for a CRM write: its origin and the required idempotency key. */
function writeHeaders(): Record<string, string> {
  return {
    origin: apiOrigin(),
    'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
  };
}

async function signIn(
  page: Page,
  credentials: Credentials = adminCredentials,
): Promise<void> {
  await page.goto(appPath('/login'));
  await page.getByLabel('Username or email').fill(credentials.username);
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

function unique(prefix: string): string {
  return `${prefix} ${randomUUID().slice(0, 8)}`;
}

async function createRecord(
  page: Page,
  repository: string,
  values: Record<string, unknown>,
): Promise<RecordRow> {
  const response = await page
    .context()
    .request.post(apiPath(`/${repository}/create`), {
      headers: writeHeaders(),
      data: values,
    });
  expect(response.status(), await response.text()).toBe(200);
  const body = (await response.json()) as {
    data?: RecordRow & { record?: RecordRow };
  };
  const record = body.data?.record ?? body.data;
  if (!record?.id) {
    throw new Error(
      `The CRM API did not return a record id for ${repository}.`,
    );
  }
  return record;
}

async function findRows(
  page: Page,
  repository: string,
  filter: Record<string, unknown> = {},
): Promise<RecordRow[]> {
  const response = await page
    .context()
    .request.post(apiPath(`/${repository}/findMany`), {
      headers: writeHeaders(),
      data: { filter },
    });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { data: RecordRow[] }).data;
}

async function createCompany(
  page: Page,
  extra: Record<string, unknown> = {},
): Promise<RecordRow> {
  const created = await createRecord(page, 'crmCompanies', {
    name: unique('Company'),
    ...extra,
  });
  const [row] = await findRows(page, 'crmCompanies', { id: created.id });
  return row ?? created;
}

async function createContact(
  page: Page,
  values: Record<string, unknown>,
): Promise<RecordRow> {
  const created = await createRecord(page, 'crmContacts', {
    firstName: 'Person',
    lastName: unique('Contact'),
    ...values,
  });
  // The repository create answer carries the new id; read the record back for
  // its fields (name, e-mail) that the answer does not repeat.
  const [row] = await findRows(page, 'crmContacts', { id: created.id });
  return row ?? created;
}

/** Creates an Opportunity and walks it through the pipeline to Won. */
async function createWonOpportunity(
  page: Page,
  companyId: string,
  contactId?: string,
): Promise<RecordRow> {
  const opportunity = await createRecord(page, 'crmOpportunities', {
    title: unique('Won deal'),
    companyId,
    ...(contactId ? { contactId } : {}),
    amountCents: 125000,
    currency: 'PLN',
  });
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const response = await page
      .context()
      .request.post(
        apiPath(`/crmOpportunities/${encodeURIComponent(opportunity.id)}/fire`),
        { headers: writeHeaders(), data: { transition } },
      );
    expect(response.status(), await response.text()).toBe(200);
  }
  return opportunity;
}

async function createPermissionSet(
  page: Page,
  grants: readonly PermissionGrant[],
): Promise<string> {
  const key = `crm-e2e-${randomUUID().slice(0, 8)}`;
  const response = await page
    .context()
    .request.post(apiPath('/authorization/permissionSets'), {
      headers: writeHeaders(),
      data: { key, grants },
    });
  expect(response.status(), await response.text()).toBe(201);
  return key;
}

async function createUser(
  page: Page,
  permissionSetKeys: readonly string[] = [],
): Promise<Credentials> {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10);
  const username = `crme2e${suffix}`;
  const password = 'CRM-e2e-user-123!';
  const response = await page.context().request.post(apiPath('/users'), {
    headers: writeHeaders(),
    data: {
      name: username,
      username,
      email: `${username}@example.test`,
      password,
      roleScopes: { app: ['member', ...permissionSetKeys] },
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return { username, password };
}

async function openAs(
  browser: Browser,
  credentials: Credentials,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, credentials);
  return { context, page };
}

/** The visible row of a table, found by a text it contains. */
function rowOf(page: Page, text: string) {
  return page.getByRole('row').filter({ hasText: text });
}

test('the company form, list and quick preview have no company e-mail', async ({
  page,
}) => {
  await signIn(page);
  await page.goto(appPath('/crm/companies'));
  await expect(page.getByRole('heading', { name: 'Companies' })).toBeVisible();

  // The list has no company e-mail column any more.
  await expect(page.getByRole('columnheader', { name: 'Email' })).toHaveCount(
    0,
  );

  const name = unique('No email company');
  await page.getByRole('button', { name: 'New company' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New company' });
  await expect(createDialog.getByLabel('Name', { exact: true })).toBeVisible();
  await expect(createDialog.getByLabel('Email')).toHaveCount(0);
  await createDialog.getByLabel('Name', { exact: true }).fill(name);
  await createDialog.getByRole('button', { name: 'Create' }).click();
  await expect(rowOf(page, name)).toBeVisible();

  // The quick preview shows the organization without an e-mail field.
  await rowOf(page, name)
    .getByRole('button', { name: `Actions for ${name}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const preview = page.getByRole('dialog', { name });
  await expect(preview.getByText('Contacts', { exact: true })).toBeVisible();
  await expect(
    preview.locator('dt').filter({ hasText: /^Email$/ }),
  ).toHaveCount(0);
});

test('a company lists its people with their own e-mail addresses', async ({
  page,
}) => {
  await signIn(page);
  const company = await createCompany(page);
  const companyName = String(company.name);

  await page.goto(appPath('/crm/companies'));
  await rowOf(page, companyName)
    .getByRole('button', { name: `Actions for ${companyName}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const preview = page.getByRole('dialog', { name: companyName });

  // Two people of the same organization, each with their own address.
  const suffix = randomUUID().slice(0, 6);
  const people = [
    {
      firstName: 'Jan',
      lastName: `Kowalski ${suffix}`,
      email: `jan-${suffix}@example.test`,
    },
    {
      firstName: 'Anna',
      lastName: `Nowak ${suffix}`,
      email: `anna-${suffix}@example.test`,
    },
  ];
  for (const person of people) {
    await preview.getByRole('button', { name: 'Add contact person' }).click();
    const contactDialog = page.getByRole('dialog', { name: 'New contact' });
    await contactDialog.getByLabel('First name').fill(person.firstName);
    await contactDialog.getByLabel('Last name').fill(person.lastName);
    await contactDialog.getByLabel('Email').fill(person.email);
    await contactDialog.getByRole('button', { name: 'Create' }).click();
    await expect(
      preview.getByRole('link', {
        name: `${person.firstName} ${person.lastName}`,
      }),
    ).toBeVisible();
  }
  await expect(preview.getByText(people[0].email)).toBeVisible();
  await expect(preview.getByText(people[1].email)).toBeVisible();
  await preview.getByRole('button', { name: 'Cancel' }).click();

  // Customer 360 lists both people, their addresses and links to their profiles.
  const contacts = await findRows(page, 'crmContacts', {
    companyId: company.id,
  });
  expect(contacts).toHaveLength(2);
  await page.goto(
    appPath(`/crm/customers/company/${encodeURIComponent(company.id)}`),
  );
  await expect(
    page.getByRole('heading', { name: companyName, exact: true }),
  ).toBeVisible();
  for (const person of people) {
    const link = page.getByRole('link', {
      name: `${person.firstName} ${person.lastName}`,
    });
    await expect(link).toBeVisible();
    const contact = contacts.find((row) => row.email === person.email);
    expect(await link.getAttribute('href')).toContain(String(contact?.id));
  }

  // Editing one person changes only that person; the company has no address.
  const edited = contacts.find((row) => row.email === people[0].email);
  await page.goto(appPath('/crm/contacts'));
  await rowOf(page, `${people[0].firstName} ${people[0].lastName}`)
    .getByRole('button', {
      name: `Actions for ${people[0].firstName} ${people[0].lastName}`,
    })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit' });
  await editDialog.getByLabel('Email').fill(`jan.nowy-${suffix}@example.test`);
  await editDialog.getByRole('button', { name: 'Save' }).click();

  const after = await findRows(page, 'crmContacts', { companyId: company.id });
  const byId = new Map(after.map((row) => [row.id, row]));
  expect(byId.get(String(edited?.id))?.email).toBe(
    `jan.nowy-${suffix}@example.test`,
  );
  const untouched = contacts.find((row) => row.email === people[1].email);
  expect(byId.get(String(untouched?.id))?.email).toBe(people[1].email);
  const [companyAfter] = await findRows(page, 'crmCompanies', {
    id: company.id,
  });
  expect(companyAfter).not.toHaveProperty('email');

  await page.goto(
    appPath(`/crm/customers/company/${encodeURIComponent(company.id)}`),
  );
  await expect(page.getByText(`jan.nowy-${suffix}@example.test`)).toBeVisible();
  await expect(page.getByText(people[1].email)).toBeVisible();
});

test('the company profile starts a lead with the company and its people', async ({
  page,
}) => {
  await signIn(page);
  const company = await createCompany(page);
  const suffix = randomUUID().slice(0, 6);
  const first = await createContact(page, {
    companyId: company.id,
    firstName: 'Ala',
    lastName: `First ${suffix}`,
    email: `ala-${suffix}@example.test`,
  });
  const second = await createContact(page, {
    companyId: company.id,
    firstName: 'Ola',
    lastName: `Second ${suffix}`,
    email: `ola-${suffix}@example.test`,
  });

  await page.goto(
    appPath(`/crm/customers/company/${encodeURIComponent(company.id)}`),
  );
  await page.getByRole('button', { name: 'Create lead' }).click();
  const dialog = page.getByRole('dialog', { name: 'New lead' });
  // The Radix select shows the raw value until its items have mounted, so the
  // preselection is checked on the open list: the prefilled company is the
  // selected option and only its people are offered.
  await dialog.getByLabel('Organization').click();
  await expect(
    page.getByRole('option', { name: String(company.name), exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await page
    .getByRole('option', { name: String(company.name), exact: true })
    .click();

  // The contact list is limited to the people of the prefilled company.
  await dialog.getByLabel('Contact person').click();
  await expect(
    page.getByRole('option', { name: `Ala First ${suffix}`, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('option', { name: `Ola Second ${suffix}`, exact: true }),
  ).toBeVisible();
  await page
    .getByRole('option', { name: `Ala First ${suffix}`, exact: true })
    .click();

  const title = unique('Lead from company');
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const [lead] = await findRows(page, 'crmLeads', { title });
  expect(lead?.companyId).toBe(company.id);
  expect(lead?.contactId).toBe(first.id);
  expect(second.id).toBeTruthy();
});

test('a project needs a won opportunity and opens from the company profile', async ({
  page,
}) => {
  await signIn(page);
  const company = await createCompany(page);
  const contact = await createContact(page, { companyId: company.id });

  await page.goto(
    appPath(`/crm/customers/company/${encodeURIComponent(company.id)}`),
  );
  const needsWon = page.getByText(
    'A project starts from a won opportunity. Create a lead, convert it to an opportunity and mark it Won first.',
  );
  await expect(needsWon).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Create project' }),
  ).toBeDisabled();

  const opportunity = await createWonOpportunity(page, company.id, contact.id);
  await page.reload();
  const createProject = page.getByRole('button', { name: 'Create project' });
  await expect(createProject).toBeEnabled();
  await createProject.click();

  const dialog = page.getByRole('dialog', { name: 'Create project' });
  await dialog.getByLabel('Won opportunity').click();
  await page
    .getByRole('option', { name: String(opportunity.title), exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Create project' }).click();

  const openCreated = page.getByRole('link', { name: /Open the project/ });
  await expect(openCreated).toBeVisible();
  await openCreated.click();
  await expect(page).toHaveURL(/projectId=/);
  await expect(
    page.getByRole('dialog', { name: String(opportunity.title) }),
  ).toBeVisible();
  await expect(page.getByText('Planned').first()).toBeVisible();
});

test('a private contact without a company keeps its own profile', async ({
  page,
}) => {
  await signIn(page);
  const contact = await createContact(page, {
    firstName: 'Private',
    lastName: unique('Person'),
    email: `private-${randomUUID().slice(0, 6)}@example.test`,
  });
  await page.goto(
    appPath(`/crm/customers/contact/${encodeURIComponent(contact.id)}`),
  );
  await expect(page.getByText(String(contact.email))).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Add contact person' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('main').getByText('Contacts', { exact: true }),
  ).toHaveCount(0);
});

test('a contact outside the viewer scope is not revealed in the company profile', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const company = await createCompany(page);
  const secretEmail = `secret-${randomUUID().slice(0, 8)}@example.test`;
  const secret = await createContact(page, {
    companyId: company.id,
    firstName: 'Secret',
    lastName: 'Person',
    email: secretEmail,
  });
  const allRecords = 'allRecords';
  const permissionSet = await createPermissionSet(page, [
    {
      resource: { type: 'composite', id: 'crm.companies' },
      actions: [
        {
          action: 'view',
          policy: { type: 'composite', scopes: { companies: allRecords } },
        },
      ],
    },
    {
      resource: { type: 'composite', id: 'crm.contacts' },
      actions: [
        {
          action: 'view',
          // A contact policy that selects only the viewer's own records: the
          // person exists, but this viewer may not read it.
          policy: { type: 'composite', scopes: { contacts: 'recordsIOwn' } },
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
              companies: allRecords,
              contacts: 'recordsIOwn',
              opportunities: allRecords,
              leads: allRecords,
              tasks: allRecords,
              timeEntries: allRecords,
              transitions: allRecords,
              notes: allRecords,
              matters: allRecords,
              attachments: allRecords,
            },
          },
        },
      ],
    },
  ]);
  const viewerCredentials = await createUser(page, [permissionSet]);
  const { context, page: viewer } = await openAs(browser, viewerCredentials);
  try {
    await viewer.goto(
      appPath(`/crm/customers/company/${encodeURIComponent(company.id)}`),
    );
    await expect(
      viewer.getByRole('heading', { name: String(company.name), exact: true }),
    ).toBeVisible();
    await expect(viewer.getByText(secretEmail)).toHaveCount(0);
    await expect(viewer.getByText('Secret Person')).toHaveCount(0);

    // The person's own profile is out of scope too.
    const denied = await viewer.request.get(
      apiPath(`/crmCustomers/contact/${encodeURIComponent(secret.id)}/360`),
    );
    expect(denied.status()).toBe(404);
  } finally {
    await context.close();
  }
});

test('a refused contact read is an error, not an empty list', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const company = await createCompany(page);
  const permissionSet = await createPermissionSet(page, [
    {
      resource: { type: 'composite', id: 'crm.companies' },
      actions: [
        {
          action: 'view',
          policy: { type: 'composite', scopes: { companies: 'allRecords' } },
        },
      ],
    },
  ]);
  const viewerCredentials = await createUser(page, [permissionSet]);
  const { context, page: viewer } = await openAs(browser, viewerCredentials);
  try {
    await viewer.goto(appPath('/crm/companies'));
    await rowOf(viewer, String(company.name))
      .getByRole('button', { name: `Actions for ${company.name}` })
      .click();
    await viewer.getByRole('menuitem', { name: 'View' }).click();
    const preview = viewer.getByRole('dialog', { name: String(company.name) });
    await expect(
      preview.getByRole('alert').filter({ hasText: 'crmContacts' }),
    ).toBeVisible();
    await expect(
      preview.getByText('No contact person is recorded yet.'),
    ).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('legacy company addresses stay behind the administrative review', async ({
  page,
  browser,
}) => {
  await signIn(page);
  // The review collection is not an ordinary CRM endpoint.
  const ordinary = await page
    .context()
    .request.post(apiPath('/crmCompanyEmailMigrationReview/findMany'), {
      headers: writeHeaders(),
      data: {},
    });
  expect(ordinary.status()).toBe(404);

  const adminList = await page
    .context()
    .request.get(apiPath('/crmCompanyEmailReviews'), {
      headers: { origin: apiOrigin() },
    });
  expect(adminList.status()).toBe(200);
  expect(
    Array.isArray(((await adminList.json()) as { data?: unknown }).data),
  ).toBe(true);

  const viewerCredentials = await createUser(page);
  const { context, page: viewer } = await openAs(browser, viewerCredentials);
  try {
    const deniedList = await viewer.request.get(
      apiPath('/crmCompanyEmailReviews'),
    );
    expect(deniedList.status()).toBe(403);
    const deniedDecision = await viewer.request.post(
      apiPath(`/crmCompanyEmailReviews/${randomUUID()}/resolve`),
      { headers: writeHeaders(), data: { contactId: randomUUID() } },
    );
    expect(deniedDecision.status()).toBe(403);
  } finally {
    await context.close();
  }
});
