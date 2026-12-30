/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';
const evidenceDirectory = process.env.CRM_LEADS_EVIDENCE;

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
  headers: Record<string, string> = {},
) {
  return page.request.post(new URL(`api/${path}`, appRoot).toString(), {
    data,
    headers: {
      origin: applicationOrigin,
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      ...headers,
    },
  });
}

async function createCompany(page: Page, name: string): Promise<string> {
  const response = await postApi(page, 'crmCompanies/create', { name });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    data?: { id?: string; record?: { id?: string } };
  };
  const id = body.data?.record?.id ?? body.data?.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createContact(
  page: Page,
  companyId: string,
  firstName: string,
  lastName: string,
): Promise<void> {
  const response = await postApi(page, 'crmContacts/create', {
    companyId,
    firstName,
    lastName,
  });
  expect(response.ok()).toBe(true);
}

/** A matter that is not linked to the lead under test, so "Link a matter" has an option. */
async function createMatter(page: Page, title: string): Promise<void> {
  const response = await postApi(page, 'crmMatters/create', { title });
  expect(response.ok()).toBe(true);
}

test('creates and filters leads, links tasks, and converts in Opportunities', async ({
  page,
}) => {
  test.setTimeout(600_000);
  const suffix = Date.now();
  const companyName = `Lead company ${suffix}`;
  const contactName = `Ada Prospect ${suffix}`;
  const title = `Analytics lead ${suffix}`;
  const emptyTitle = `Unqualified lead ${suffix}`;
  const leadTask = `Call lead ${suffix}`;
  const existingTask = `Existing follow-up ${suffix}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminUsername, adminPassword);
  const companyId = await createCompany(page, companyName);
  const firstName = 'Ada';
  const lastName = `Prospect ${suffix}`;
  await createContact(page, companyId, firstName, lastName);
  // Created before the lead drawer loads its matter list, so "Link a matter"
  // always has an option, even on a database no other test has touched.
  const linkableMatterTitle = `Linkable matter ${suffix}`;
  await createMatter(page, linkableMatterTitle);

  await page.goto(new URL('crm/leads', appRoot).toString());
  await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Lead', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Lead', exact: true }).click();
  const createLeadDialog = page.getByRole('dialog', { name: 'New lead' });
  await createLeadDialog.getByLabel('Title').fill(title);
  await createLeadDialog.getByLabel('Organization').click();
  await page.getByRole('option', { name: companyName }).click();
  await createLeadDialog.getByLabel('Contact person').click();
  await page.getByRole('option', { name: contactName }).click();
  await createLeadDialog.getByLabel('Labels').fill('HOT LEAD, WARM');
  await createLeadDialog.getByRole('button', { name: 'Add label' }).click();
  await createLeadDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();

  const leadRow = page.getByRole('row').filter({ hasText: title });
  await expect(leadRow).toContainText(contactName);
  await expect(leadRow).toContainText(companyName);
  await expect(leadRow).toContainText('HOT LEAD');
  await expect(leadRow).toContainText('WARM');
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-leads-inbox-desktop.png'),
      fullPage: true,
    });
  }

  await page.getByRole('button', { name: 'Lead', exact: true }).click();
  const emptyLeadDialog = page.getByRole('dialog', { name: 'New lead' });
  await emptyLeadDialog.getByLabel('Title').fill(emptyTitle);
  await emptyLeadDialog.getByLabel('Labels').fill('COLD');
  await emptyLeadDialog.getByRole('button', { name: 'Add label' }).click();
  await emptyLeadDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  const emptyLeadRow = page.getByRole('row').filter({ hasText: emptyTitle });
  await expect(emptyLeadRow).toBeVisible();
  await expect(emptyLeadRow.getByRole('cell').nth(2)).toHaveText('—');
  await emptyLeadRow.getByRole('link', { name: emptyTitle }).click();
  const emptyLeadDrawer = page.getByRole('dialog', { name: emptyTitle });
  await emptyLeadDrawer
    .getByRole('button', { name: 'Edit lead details' })
    .click();
  const editEmptyLeadDialog = page.getByRole('dialog', { name: 'Edit lead' });
  await editEmptyLeadDialog.getByLabel('Organization').click();
  await page.getByRole('option', { name: companyName }).click();
  await editEmptyLeadDialog.getByLabel('Contact person').click();
  await page.getByRole('option', { name: contactName }).click();
  await editEmptyLeadDialog.getByLabel('Prospect status').click();
  await page.getByRole('option', { name: 'Qualified', exact: true }).click();
  await editEmptyLeadDialog.getByRole('button', { name: 'Save' }).click();
  await expect(emptyLeadDrawer.getByText(contactName)).toBeVisible();
  await expect(emptyLeadDrawer.getByText(companyName)).toBeVisible();
  await emptyLeadDrawer
    .getByRole('button', { name: 'Convert to opportunity' })
    .click();
  await expect(emptyLeadDrawer.getByText('Converted').first()).toBeVisible();

  await page.goto(new URL('crm/leads', appRoot).toString());
  await page.locator('#crm-leads-label-filter').click();
  await page.getByRole('option', { name: 'HOT LEAD', exact: true }).click();
  await expect(leadRow).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: emptyTitle }),
  ).toHaveCount(0);
  // The filters live in the URL, so a reload keeps the same view.
  await expect(page).toHaveURL(/[?&]label=HOT\+LEAD/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible({
    timeout: 60_000,
  });
  const labelFilter = page.getByRole('combobox', { name: 'All labels' });
  await expect(labelFilter).toHaveText(/HOT LEAD/, { timeout: 60_000 });
  await expect(leadRow).toBeVisible();

  await page.locator('#crm-leads-owner-filter').click();
  await page.getByRole('option', { name: 'My leads' }).click();
  await expect(page).toHaveURL(/[?&]owner=mine/);
  await expect(leadRow).toBeVisible();
  // One visible control clears every list filter and drops them from the URL.
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/label=|owner=/);
  const search = page.getByRole('searchbox', {
    name: 'Search title, contact, organization or labels',
  });
  await search.fill(`No matching lead ${suffix}`);
  await expect(page.getByText('No leads match these filters.')).toBeVisible();
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-leads-inbox-empty.png'),
      fullPage: true,
    });
  }
  await search.fill('');
  await expect(leadRow).toBeVisible();

  // Row actions are one menu per row, reachable from the keyboard without hover.
  const actionsButton = leadRow.getByRole('button', {
    name: `Actions for ${title}`,
  });
  await actionsButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  await leadRow.getByRole('link', { name: title }).click();
  const leadDrawer = page.getByRole('dialog', { name: title });
  await leadDrawer.getByRole('button', { name: 'Edit lead details' }).click();
  const editLabelsDialog = page.getByRole('dialog', { name: 'Edit lead' });
  await editLabelsDialog.getByRole('button', { name: 'Remove WARM' }).click();
  await editLabelsDialog.getByLabel('Labels').fill('WEBSITE LEADS');
  await editLabelsDialog.getByRole('button', { name: 'Add label' }).click();
  await editLabelsDialog.getByRole('button', { name: 'Save' }).click();
  await expect(leadDrawer.getByText('WEBSITE LEADS')).toBeVisible();
  await expect(leadDrawer.getByText('WARM', { exact: true })).toHaveCount(0);

  await leadDrawer.getByRole('button', { name: 'Create task' }).click();
  const createTaskDialog = page.getByRole('dialog', { name: 'Create task' });
  await createTaskDialog.getByLabel('Subject').fill(leadTask);
  await createTaskDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(leadDrawer.getByText(leadTask)).toBeVisible();

  await page.goto(new URL('crm/tasks', appRoot).toString());
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Subject').fill(existingTask);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  // The task list pages, so confirm the record through the API instead of
  // relying on the new task being on the first page.
  const createdTasks = await postApi(page, 'crmTasks/findMany', {
    filter: { subject: existingTask },
  });
  expect(createdTasks.ok()).toBe(true);
  expect(
    ((await createdTasks.json()) as { data: Array<{ subject: string }> }).data,
  ).toEqual([expect.objectContaining({ subject: existingTask })]);

  await page.goto(new URL('crm/leads', appRoot).toString());
  await page.getByRole('link', { name: title }).click();
  const reopenedLeadDrawer = page.getByRole('dialog', { name: title });
  await reopenedLeadDrawer
    .getByRole('button', { name: 'Link existing task' })
    .click();
  const linkTaskDialog = page.getByRole('dialog', {
    name: 'Link existing task',
  });
  await linkTaskDialog.getByRole('combobox', { name: 'Subject' }).click();
  await page.getByRole('option', { name: existingTask, exact: true }).click();
  await linkTaskDialog
    .getByRole('button', { name: 'Link existing task', exact: true })
    .click();
  await expect(reopenedLeadDrawer.getByText(existingTask)).toBeVisible();

  await page.reload();
  const persistedLeadDrawer = page.getByRole('dialog', { name: title });
  await expect(persistedLeadDrawer.getByText(leadTask)).toBeVisible();
  await expect(persistedLeadDrawer.getByText(existingTask)).toBeVisible();

  // A lead can hold several legal matters; one is created from the lead and
  // an existing one is linked to it.
  await persistedLeadDrawer
    .getByRole('button', { name: 'Create a matter' })
    .click();
  const createMatterDialog = page.getByRole('dialog', {
    name: 'Create a matter',
  });
  await createMatterDialog
    .getByLabel('Title')
    .fill(`Contract review ${suffix}`);
  await createMatterDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    persistedLeadDrawer.getByText(`Contract review ${suffix}`),
  ).toBeVisible();
  await persistedLeadDrawer
    .getByRole('button', { name: 'Link a matter' })
    .click();
  const linkMatterDialog = page.getByRole('dialog', { name: 'Link a matter' });
  await linkMatterDialog
    .getByRole('combobox', { name: 'Existing matter' })
    .click();
  const linkableMatterOption = page.getByRole('option', {
    name: new RegExp(linkableMatterTitle),
  });
  await expect(linkableMatterOption).toBeVisible();
  await linkableMatterOption.click();
  await linkMatterDialog
    .getByRole('button', { name: 'Link a matter', exact: true })
    .click();
  await expect(linkMatterDialog).toHaveCount(0);
  await expect(
    persistedLeadDrawer.getByText(linkableMatterTitle),
  ).toBeVisible();
  await expect(
    persistedLeadDrawer.getByText(`Contract review ${suffix}`),
  ).toBeVisible();
  await expect(
    persistedLeadDrawer.getByRole('listitem').filter({ hasText: '·' }),
  ).toHaveCount(2);
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-lead-matters.png'),
      fullPage: true,
    });
  }

  // Conversion is offered only after the prospect has been qualified.
  await persistedLeadDrawer
    .getByRole('button', { name: 'Edit lead details' })
    .click();
  const qualifyLeadDialog = page.getByRole('dialog', { name: 'Edit lead' });
  await qualifyLeadDialog.getByLabel('Prospect status').click();
  await page.getByRole('option', { name: 'Qualified', exact: true }).click();
  await qualifyLeadDialog.getByRole('button', { name: 'Save' }).click();
  await expect(persistedLeadDrawer.getByText('Qualified')).toBeVisible();
  await persistedLeadDrawer
    .getByRole('button', { name: 'Edit lead details' })
    .click();
  const qualifyDialog = page.getByRole('dialog', { name: 'Edit lead' });
  await qualifyDialog.getByLabel('Prospect status').click();
  await page.getByRole('option', { name: 'Qualified', exact: true }).click();
  await qualifyDialog.getByRole('button', { name: 'Save' }).click();
  await persistedLeadDrawer
    .getByRole('button', { name: 'Convert to opportunity' })
    .click();
  await expect(
    persistedLeadDrawer.getByText('Converted').first(),
  ).toBeVisible();
  await expect(persistedLeadDrawer.getByText(leadTask)).toBeVisible();
  await expect(persistedLeadDrawer.getByText(existingTask)).toBeVisible();
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-lead-converted-detail.png'),
      fullPage: true,
    });
  }

  await page.goto(new URL('crm/opportunities', appRoot).toString());
  await page.getByRole('tab', { name: 'List' }).click();
  // The converted deal may be past the first page of a populated list, so
  // narrow the board to it instead of relying on its position.
  await page
    .getByRole('searchbox', { name: 'Search deals or companies' })
    .fill(title);
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Kanban' }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL('crm/leads', appRoot).toString());
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  // The phone card carries the same row actions as the table row.
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: title })
      .getByRole('button', { name: `Actions for ${title}` }),
  ).toBeVisible();
  const overflowsHorizontally = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(overflowsHorizontally).toBe(false);
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-leads-inbox-phone.png'),
      fullPage: true,
    });
  }
});

test('shows a lead read failure separately from an empty list and retries', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page, adminUsername, adminPassword);
  const title = `Retry lead ${Date.now()}`;
  const createLeadResponse = await postApi(page, 'crmLeads/create', {
    title,
    labels: [],
  });
  expect(createLeadResponse.ok()).toBe(true);

  let failLeadRead = true;
  await page.route('**/api/crmLeads/findMany', async (route) => {
    if (!failLeadRead) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 503,
      json: { errors: [{ message: 'Seeded lead list failure' }] },
    });
  });
  await page.goto(new URL('crm/leads', appRoot).toString());
  await expect(
    page.getByText('Unable to load list', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('No leads yet.', { exact: true })).toHaveCount(0);
  const retryButton = page.getByRole('button', { name: 'Retry' });
  await expect(retryButton).toBeVisible();
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-leads-inbox-error.png'),
      fullPage: true,
    });
  }

  failLeadRead = false;
  await retryButton.click();
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
  await page.unroute('**/api/crmLeads/findMany');
});

test('denies lead access to a signed-in user without lead permission', async ({
  browser,
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page, adminUsername, adminPassword);
  const username = `leadreader${Date.now()}`;
  const password = 'Lead-permission-test-123!';
  const createUserResponse = await postApi(
    page,
    'users',
    {
      name: username,
      username,
      email: `${username}@example.test`,
      password,
      roleScopes: { app: ['member'] },
    },
    {
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
    },
  );
  expect(createUserResponse.status(), await createUserResponse.text()).toBe(
    201,
  );

  const unauthorizedContext = await browser.newContext();
  try {
    const unauthorizedPage = await unauthorizedContext.newPage();
    await signIn(unauthorizedPage, username, password);
    const deniedList = await postApi(unauthorizedPage, 'crmLeads/findMany', {});
    expect(deniedList.status()).toBe(403);
  } finally {
    await unauthorizedContext.close();
  }
});

test.describe('phone touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('opens the row actions of a lead card with a tap', async ({ page }) => {
    await signIn(page, adminUsername, adminPassword);
    const title = `Tap lead ${Date.now()}`;
    const response = await postApi(page, 'crmLeads/create', {
      title,
      labels: [],
    });
    expect(response.ok()).toBe(true);
    await page.goto(new URL('crm/leads', appRoot).toString());
    const card = page.getByRole('listitem').filter({ hasText: title });
    await expect(card.getByRole('link', { name: title })).toBeVisible();
    await card.getByRole('button', { name: `Actions for ${title}` }).tap();
    await page.getByRole('menuitem', { name: 'View' }).tap();
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
  });
});

test('shows the leads workspace in Polish and dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminUsername, adminPassword);
  await page.goto(new URL('crm/leads', appRoot).toString());

  // Dark color mode from the account menu.
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.getByRole('menuitem', { name: 'Theme' }).click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  // Switch the language like a user: the account menu updates the interface,
  // browser storage and the server preference together, so it survives a reload.
  // Return from the appearance submenu, then use the menu's roving focus to
  // reach the language submenu trigger.
  await page.keyboard.press('Escape');
  const themeMenuItem = page.getByRole('menuitem', { name: 'Theme' });
  await expect(themeMenuItem).toBeFocused();
  const languageMenuItem = page.getByRole('menuitem', { name: 'Language' });
  await expect(languageMenuItem).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(languageMenuItem).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const englishOption = page.getByRole('menuitemradio', { name: 'English' });
  const polishOption = page.getByRole('menuitemradio', { name: 'polski' });
  await expect(englishOption).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(polishOption).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Leady' })).toBeVisible();
  await expect(
    page.getByRole('tab', { name: 'Wymagają decyzji' }),
  ).toBeVisible();
  await expect(page.getByRole('searchbox', { name: /Szukaj/ })).toBeVisible();
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-leads-pl-dark.png'),
      fullPage: true,
    });
  }

  // The create dialog groups its fields under translated section names.
  await page.getByRole('button', { name: 'Lead', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nowy lead' });
  await expect(dialog.getByRole('group', { name: 'Dane leada' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Zgłoszenie' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Etykiety' })).toBeVisible();
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-lead-create-pl-dark.png'),
      fullPage: true,
    });
  }
});
