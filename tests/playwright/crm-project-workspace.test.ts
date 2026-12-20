/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
test.describe.configure({ timeout: 300_000 });

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function postApi(
  page: Page,
  path: string,
  data: unknown,
): Promise<{ ok: boolean; body: unknown }> {
  const response = await page.request.post(
    new URL(`api/${path}`, appRoot).toString(),
    {
      data,
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  return { ok: response.ok(), body: await response.json() };
}

function createdId(body: unknown): string {
  const data = (body as { data?: Record<string, unknown> }).data;
  const record = data?.record as { id?: string } | undefined;
  const id = record?.id ?? (data?.id as string | undefined);
  expect(id).toBeTruthy();
  return id as string;
}

test('the projects workspace lists, opens and keeps one project consistent', async ({
  page,
}) => {
  const suffix = Date.now();
  const companyName = `Workspace company ${suffix}`;
  const opportunityTitle = `Workspace deal ${suffix}`;
  const deliveryTask = `Delivery kickoff ${suffix}`;

  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminUsername, adminPassword);

  // A won opportunity opens the project; the workspace never creates one.
  const company = await postApi(page, 'crmCompanies/create', {
    name: companyName,
  });
  expect(company.ok).toBe(true);
  const companyId = createdId(company.body);
  const opportunity = await postApi(page, 'crmOpportunities/create', {
    title: opportunityTitle,
    companyId,
  });
  expect(opportunity.ok).toBe(true);
  const opportunityId = createdId(opportunity.body);
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const fired = await postApi(
      page,
      `crmOpportunities/${opportunityId}/fire`,
      { transition },
    );
    expect(fired.ok).toBe(true);
  }

  // A project whose client is only a contact person: the list names the
  // person through the same fallback as the drawer and the full page.
  const contactFirstName = 'Contact';
  const contactLastName = `Only ${suffix}`;
  const contact = await postApi(page, 'crmContacts/create', {
    firstName: contactFirstName,
    lastName: contactLastName,
  });
  expect(contact.ok).toBe(true);
  const contactId = createdId(contact.body);
  const contactOpportunityTitle = `Contact-only deal ${suffix}`;
  const contactOpportunity = await postApi(page, 'crmOpportunities/create', {
    title: contactOpportunityTitle,
    contactId,
  });
  expect(contactOpportunity.ok).toBe(true);
  const contactOpportunityId = createdId(contactOpportunity.body);
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const fired = await postApi(
      page,
      `crmOpportunities/${contactOpportunityId}/fire`,
      { transition },
    );
    expect(fired.ok).toBe(true);
  }

  // 1. The list shows the project with its client, source and written status.
  await page.goto(new URL('crm/projects', appRoot).toString());
  const row = page.getByRole('row').filter({ hasText: opportunityTitle });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Planned');
  await expect(row).toContainText(companyName);
  const contactRow = page
    .getByRole('row')
    .filter({ hasText: contactOpportunityTitle });
  await expect(contactRow).toContainText(
    `${contactFirstName} ${contactLastName}`,
  );

  // 2. The status filter narrows the list and Clear filters restores it.
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Completed', exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(
    page.getByText('No projects match these filters.'),
  ).toBeVisible();
  await page.getByRole('button', { name: /Clear filters/ }).click();
  await expect(
    page.getByRole('row').filter({ hasText: opportunityTitle }),
  ).toBeVisible();

  // 3. The drawer shows the same project and changes its status.
  await page
    .getByRole('link', { name: opportunityTitle, exact: true })
    .first()
    .click();
  const drawer = page.getByRole('dialog', { name: opportunityTitle });
  await expect(drawer.getByTestId('project-preview')).toBeVisible();
  await expect(drawer.getByText(companyName)).toBeVisible();
  await drawer.getByRole('combobox', { name: 'Change status' }).click();
  await page.getByRole('option', { name: 'In progress', exact: true }).click();
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Project status updated.')).toBeVisible();

  // 4. The only form action is a delivery task.
  await drawer.getByRole('button', { name: 'New delivery task' }).click();
  const taskDialog = page.getByRole('dialog', { name: 'New delivery task' });
  await taskDialog.getByLabel(/Subject/).fill(deliveryTask);
  await taskDialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(drawer.getByText(deliveryTask)).toBeVisible();

  // 5. The full page shows the same status and client as the list.
  await page.keyboard.press('Escape');
  const updatedRow = page
    .getByRole('row')
    .filter({ hasText: opportunityTitle });
  await expect(updatedRow).toContainText('In progress');
  await updatedRow.getByRole('button', { name: /Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Open full page' }).click();
  await expect(page).toHaveURL(/\/crm\/projects\/[^/]+$/);
  await expect(
    page.getByRole('heading', { name: opportunityTitle }),
  ).toBeVisible();
  await expect(page.getByText('In progress').first()).toBeVisible();
  // The child page covers the list, which stays mounted underneath: scope to the page layer.
  const detailPage = page.locator('[data-slot="route-child-page"]');
  await expect(
    detailPage.getByRole('link', { name: companyName }),
  ).toBeVisible();
  await expect(detailPage.getByText(deliveryTask)).toBeVisible();

  // 6. The breadcrumb returns to the list.
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Projects' })
    .click();
  await expect(page).toHaveURL(/\/crm\/projects$/);

  // 7. A phone gets cards, not the table, with the same project and status.
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page
    .locator('[data-slot="data-table-card"]')
    .filter({ hasText: opportunityTitle });
  await expect(card).toBeVisible();
  await expect(card).toContainText('In progress');
  await expect(card).toContainText(companyName);
  await expect(page.getByRole('table')).toHaveCount(0);

  // 8. A project that does not exist is denied, not shown empty.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('crm/projects/does-not-exist', appRoot).toString());
  await expect(
    page.getByText(
      'This project could not be found or your role cannot view it.',
    ),
  ).toBeVisible();

  // 9. A failed list read offers a retry that reads again.
  await page.goto(new URL('crm/projects', appRoot).toString());
  await page.route('**/api/crmProjects/list', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: 'Failure for the test' } }),
    }),
  );
  await page.reload();
  await expect(page.getByText('Unable to load list')).toBeVisible();
  await page.unroute('**/api/crmProjects/list');
  await page.getByRole('button', { name: /Retry/ }).click();
  await expect(
    page.getByRole('row').filter({ hasText: opportunityTitle }),
  ).toBeVisible();
});
