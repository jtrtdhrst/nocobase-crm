/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(
  page: Page,
  username = adminUsername,
  password = adminPassword,
): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function postApi(page: Page, path: string, data: unknown) {
  return page.request.post(new URL(`api/${path}`, appRoot).toString(), {
    data,
    headers: {
      origin: applicationOrigin,
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
    },
  });
}

async function apiRows<T>(page: Page, repository: string): Promise<T[]> {
  const response = await page.request.post(
    new URL(`api/${repository}/findMany`, appRoot).toString(),
    { data: {}, headers: { origin: applicationOrigin } },
  );
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { data: T[] }).data;
}

test('company and contact persons: one email per person, previews, lead and project', async ({
  page,
  browser,
}) => {
  // The dev server compiles each page on first visit, and this flow crosses
  // many pages; keep the test timeout above the per-action timeouts.
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('crm/companies', appRoot).toString());

  // 1. A company form has no Email field.
  const companyName = `E2E contacts ${Date.now()}`;
  await page.getByRole('button', { name: 'New company' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New company' });
  await expect(createDialog.getByLabel('Email')).toHaveCount(0);
  await createDialog.getByLabel('Name', { exact: true }).fill(companyName);
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  const companyRow = page.getByRole('row').filter({ hasText: companyName });
  await expect(companyRow).toBeVisible();
  const companyId = companyIdOf(
    await apiRows(page, 'crmCompanies'),
    companyName,
  );

  // 2. The list and the quick preview show no company email.
  await expect(page.getByRole('columnheader', { name: 'Email' })).toHaveCount(
    0,
  );
  await companyRow
    .getByRole('button', { name: `Actions for ${companyName}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const preview = page.getByRole('dialog', { name: companyName });
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Email', { exact: true })).toHaveCount(0);
  await expect(preview.getByText('Contact persons')).toBeVisible();
  await expect(
    preview.getByText('No contact person is recorded yet.'),
  ).toBeVisible();

  // 3. Two contact persons for the same company, with different emails.
  const people = [
    {
      firstName: 'Ala',
      lastName: 'First',
      email: `ala.${Date.now()}@example.test`,
      phone: '+48 500 100 200',
      title: 'Director',
    },
    {
      firstName: 'Bogdan',
      lastName: 'Second',
      email: `bogdan.${Date.now()}@example.test`,
      phone: '+48 500 300 400',
      title: 'Lawyer',
    },
  ];
  for (const person of people) {
    await preview.getByRole('button', { name: 'Add contact person' }).click();
    const contactDialog = page.getByRole('dialog', {
      name: 'Add contact person',
    });
    await contactDialog.getByLabel('First name').fill(person.firstName);
    await contactDialog.getByLabel('Last name').fill(person.lastName);
    await contactDialog.getByLabel('Email').fill(person.email);
    await contactDialog.getByLabel('Phone').fill(person.phone);
    await contactDialog.getByLabel('Job title').fill(person.title);
    await contactDialog
      .getByRole('button', { name: 'Create', exact: true })
      .click();
    await expect(
      preview.getByText(person.email, { exact: false }),
    ).toBeVisible();
  }

  // 4. The company profile shows both people, their addresses and links.
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toBeHidden();
  await companyRow
    .getByRole('button', { name: `Actions for ${companyName}` })
    .click();
  await page.getByRole('menuitem', { name: 'Open Customer 360' }).click();
  await expect(page).toHaveURL(/\/crm\/customers\/company\//);
  for (const person of people) {
    const link = page.getByRole('link', {
      name: `${person.firstName} ${person.lastName}`,
    });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', /\/crm\/customers\/contact\//);
    await expect(page.getByText(person.email, { exact: false })).toBeVisible();
  }
  await expect(page.getByText('Email', { exact: true })).toHaveCount(0);

  // 5. Changing one person's email leaves the other person and the company alone.
  await page.goto(new URL('crm/contacts', appRoot).toString());
  const changedEmail = `ala.changed.${Date.now()}@example.test`;
  const personRow = page
    .getByRole('row')
    .filter({ hasText: `${people[0].firstName} ${people[0].lastName}` });
  await personRow
    .getByRole('button', {
      name: `Actions for ${people[0].firstName} ${people[0].lastName}`,
    })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit' });
  await editDialog.getByLabel('Email').fill(changedEmail);
  await editDialog.getByRole('button', { name: 'Save' }).click();
  await expect(personRow.getByText(changedEmail)).toBeVisible();
  await page.goto(new URL('crm/companies', appRoot).toString());
  await companyRow
    .getByRole('button', { name: `Actions for ${companyName}` })
    .click();
  await page.getByRole('menuitem', { name: 'Open Customer 360' }).click();
  await expect(page.getByText(changedEmail, { exact: false })).toBeVisible();
  await expect(page.getByText(people[1].email, { exact: false })).toBeVisible();
  await expect(page.getByText(people[0].email, { exact: false })).toHaveCount(
    0,
  );

  // 6. Create lead from the profile: company preselected, its people offered.
  await page.getByRole('button', { name: 'Create lead' }).click();
  const leadDialog = page.getByRole('dialog', { name: 'New lead' });
  // The leads workspace fetches its data before the nested dialog renders.
  await expect(leadDialog).toBeVisible({ timeout: 60_000 });
  const organization = leadDialog.getByLabel('Organization');
  // The trigger shows the selected value; its label resolves once the options
  // are open, so accept either the id or the name here.
  const organizationText = (await organization.textContent()) ?? '';
  expect(
    organizationText.includes(companyId) ||
      organizationText.includes(companyName),
  ).toBe(true);
  await organization.click();
  await expect(page.getByRole('option', { name: companyName })).toBeVisible();
  await page.keyboard.press('Escape');
  await leadDialog.getByLabel('Contact person').click();
  await expect(
    page.getByRole('option', {
      name: `${people[0].firstName} ${people[0].lastName}`,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('option', {
      name: `${people[1].firstName} ${people[1].lastName}`,
    }),
  ).toBeVisible();

  // 7. Without a won opportunity the project action explains the sequence.
  await page.goto(
    new URL(
      `crm/customers/company/${encodeURIComponent(companyId)}`,
      appRoot,
    ).toString(),
  );
  await expect(
    page.getByRole('button', { name: 'Create project' }),
  ).toBeDisabled();
  await expect(
    page.getByText(/Lead → Opportunity → Won → Project/),
  ).toBeVisible();

  // 8. A won opportunity can be selected and its project created or opened.
  const opportunityTitle = `Won deal ${Date.now()}`;
  const opportunityResponse = await postApi(page, 'crmOpportunities/create', {
    title: opportunityTitle,
    companyId,
    amountCents: 250000,
  });
  expect(opportunityResponse.ok()).toBe(true);
  const opportunities = await apiRows<{
    id: string;
    title: string;
    lifecycleVersion: number;
  }>(page, 'crmOpportunities');
  const opportunity = opportunities.find(
    (row) => row.title === opportunityTitle,
  );
  expect(opportunity).toBeTruthy();
  let version = opportunity!.lifecycleVersion;
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const fired = await postApi(
      page,
      `crmOpportunities/${encodeURIComponent(opportunity!.id)}/fire`,
      { transition, expectVersion: version },
    );
    const body = (await fired.json()) as {
      data: { version?: number; record?: { lifecycleVersion?: number } };
    };
    expect(fired.ok(), JSON.stringify(body)).toBe(true);
    version =
      body.data.version ?? body.data.record?.lifecycleVersion ?? version + 1;
  }

  await page.reload();
  const projectButton = page.getByRole('button', { name: 'Create project' });
  await expect(projectButton).toBeEnabled();
  await projectButton.click();
  const projectDialog = page.getByRole('dialog', { name: 'Create project' });
  await projectDialog.getByLabel('Won opportunity').click();
  await page.getByRole('option', { name: opportunityTitle }).click();
  // Winning already opened the delivery project, so the dialog opens it.
  await projectDialog.getByRole('button', { name: 'Open project' }).click();
  await expect(page).toHaveURL(/\/crm\/projects\//);
  await expect(
    page.getByRole('heading', { name: opportunityTitle }),
  ).toBeVisible();
  // The page shows the status in its header and again in the details card, so
  // the assertion names the details card instead of matching both.
  const projectDetails = page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'Project details' });
  await expect(projectDetails.getByText('Planned')).toBeVisible();
  const projectUrl = page.url();

  // Repeating the action opens the existing project instead of duplicating it.
  await page.goBack();
  await page.reload();
  await projectButton.click();
  await projectDialog.getByLabel('Won opportunity').click();
  await page
    .getByRole('option', { name: new RegExp(opportunityTitle) })
    .click();
  await projectDialog.getByRole('button', { name: 'Open project' }).click();
  await expect(page).toHaveURL(projectUrl);

  // 9. A private person without a company keeps their own profile.
  const privateEmail = `private.${Date.now()}@example.test`;
  const privateContact = await postApi(page, 'crmContacts/create', {
    firstName: 'Private',
    lastName: 'Person',
    email: privateEmail,
  });
  expect(privateContact.ok()).toBe(true);
  const privateId = createdIdOf((await privateContact.json()) as CreatedBody);
  await page.goto(
    new URL(
      `crm/customers/contact/${encodeURIComponent(privateId)}`,
      appRoot,
    ).toString(),
  );
  await expect(
    page.getByRole('link', { name: 'Private Person' }),
  ).toBeVisible();
  await expect(page.getByText(privateEmail)).toBeVisible();

  // 10. A role without access to the company sees the refusal, not its data.
  const username = `e2edenied${Date.now()}`;
  const deniedPassword = 'E2E-denied-123!';
  const userResponse = await postApi(page, 'users', {
    name: username,
    username,
    email: `${username}@example.test`,
    password: deniedPassword,
    roleScopes: { app: ['member'] },
  });
  expect(userResponse.status(), await userResponse.text()).toBe(201);
  const deniedContext = await browser.newContext();
  try {
    const deniedPage = await deniedContext.newPage();
    await signIn(deniedPage, username, deniedPassword);
    await deniedPage.goto(
      new URL(
        `crm/customers/company/${encodeURIComponent(companyId)}`,
        appRoot,
      ).toString(),
    );
    await expect(
      deniedPage.getByText('Your role cannot view this customer.'),
    ).toBeVisible();
    await expect(deniedPage.getByText(people[1].email)).toHaveCount(0);
    // 11. The legacy review queue is an administrative capability.
    const deniedReview = await deniedPage.request.get(
      new URL('api/crmCompanyEmailMigrationReview/list', appRoot).toString(),
      { headers: { origin: applicationOrigin } },
    );
    expect(deniedReview.status()).toBe(403);
  } finally {
    await deniedContext.close();
  }
  const adminReview = await page.request.get(
    new URL('api/crmCompanyEmailMigrationReview/list', appRoot).toString(),
    { headers: { origin: applicationOrigin } },
  );
  expect(adminReview.status()).toBe(200);
});

interface CreatedBody {
  data: { id?: string; record?: { id?: string } };
}

function createdIdOf(body: CreatedBody): string {
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

function companyIdOf(
  rows: Array<Record<string, unknown>>,
  name: string,
): string {
  const row = rows.find((entry) => entry.name === name);
  expect(row, `company ${name}`).toBeTruthy();
  return String(row!.id);
}
