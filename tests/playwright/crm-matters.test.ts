/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
test.use({ hasTouch: true });

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';
const evidenceDirectory = process.env.CRM_MATTERS_EVIDENCE;

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function postApi(page: Page, requestPath: string, data: unknown) {
  const response = await page.request.post(
    new URL(`api/${requestPath}`, appRoot).toString(),
    {
      data,
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    data?: { id?: string; record?: { id?: string } };
  };
}

async function createRecord(
  page: Page,
  requestPath: string,
  data: Record<string, unknown>,
): Promise<string> {
  const body = await postApi(page, requestPath, data);
  const id = body.data?.record?.id ?? body.data?.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function findMatters(
  page: Page,
  filter: Record<string, unknown>,
): Promise<Array<Record<string, unknown>>> {
  const body = await postApi(page, 'crmMatters/findMany', { filter });
  return (body as unknown as { data: Array<Record<string, unknown>> }).data;
}

async function capture(page: Page, name: string): Promise<void> {
  if (!evidenceDirectory) return;
  await page.screenshot({
    path: path.join(evidenceDirectory, `${name}.png`),
    fullPage: true,
  });
}

async function openMatters(page: Page): Promise<void> {
  await page.goto(new URL('crm/matters', appRoot).toString());
  // The dev server compiles a route on its first visit; a shared machine can
  // take longer than the default expect timeout before the page renders.
  await expect(
    page.getByRole('heading', { name: 'Legal matters' }),
  ).toBeVisible({ timeout: 60_000 });
}

// The search applies 300ms after typing stops; the Clear filters button is
// shown only once the applied query is in effect. Wait for that state instead
// of racing the debounce, and let the list's data requests finish first.
async function searchMatters(page: Page, value: string): Promise<void> {
  await page.getByLabel('Search matters').fill(value);
  await expect(
    page.getByRole('button', { name: 'Clear filters' }),
  ).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test('a duplicate matter number shows a readable error and saves nothing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const number = `DUP-${Date.now()}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Existing ${number}`,
    matterNumber: number,
  });
  await openMatters(page);
  await page.getByRole('button', { name: 'New matter' }).click();
  const dialog = page.getByRole('dialog', { name: 'New matter' });
  await dialog.getByLabel('Title').fill(`Duplicate ${number}`);
  await dialog.getByLabel('Matter number').fill(number);
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(
    dialog.getByText(
      'A matter with this number already exists. Choose another number.',
    ),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
  await capture(page, 'matters-duplicate-number');
  expect(await findMatters(page, { matterNumber: number })).toHaveLength(1);
});

test('editing a matter to an existing number shows the duplicate error', async ({
  page,
}) => {
  await signIn(page);
  const suffix = Date.now();
  const existingNumber = `EDIT-DUP-${suffix}`;
  const changingNumber = `EDIT-OLD-${suffix}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Existing ${suffix}`,
    matterNumber: existingNumber,
  });
  await createRecord(page, 'crmMatters/create', {
    title: `Changing ${suffix}`,
    matterNumber: changingNumber,
  });

  await openMatters(page);
  await searchMatters(page, 'EDIT-');
  const row = page.getByRole('row').filter({ hasText: `Changing ${suffix}` });
  await row
    .getByRole('button', { name: `Actions for Changing ${suffix}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit matter' });
  await dialog.getByLabel('Matter number').fill(existingNumber);
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(
    dialog.getByText(
      'A matter with this number already exists. Choose another number.',
    ),
  ).toBeVisible();
  expect(
    await findMatters(page, { matterNumber: changingNumber }),
  ).toHaveLength(1);
  expect(
    await findMatters(page, { matterNumber: existingNumber }),
  ).toHaveLength(1);
});

test('the title limit is visible and optional matter links can be cleared', async ({
  page,
}) => {
  await signIn(page);
  const suffix = Date.now();
  const companyId = await createRecord(page, 'crmCompanies/create', {
    name: `Clearable ${suffix}`,
  });
  const leadId = await createRecord(page, 'crmLeads/create', {
    title: `Clearable lead ${suffix}`,
    companyId,
    labels: [],
  });
  const opportunityId = await createRecord(page, 'crmOpportunities/create', {
    title: `Clearable opportunity ${suffix}`,
    companyId,
  });
  const number = `CLEAR-${suffix}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Clearable matter ${suffix}`,
    matterNumber: number,
    clientCompanyId: companyId,
    leadId,
    opportunityId,
  });

  await openMatters(page);
  await searchMatters(page, number);
  const row = page.getByRole('row').filter({ hasText: number });
  await row
    .getByRole('button', { name: `Actions for Clearable matter ${suffix}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit matter' });
  const longTitle = 'x'.repeat(256);
  await dialog.getByLabel('Title').fill(longTitle);
  await expect(
    dialog.getByText('The title must be 255 characters or fewer.'),
  ).toBeVisible();
  await expect(dialog.getByLabel('Title')).toHaveAttribute(
    'aria-invalid',
    'true',
  );

  await dialog.getByLabel('Title').fill(`Clearable matter ${suffix}`);
  for (const label of ['Client organization', 'Lead', 'Opportunity']) {
    await dialog.getByLabel(label).click();
    await page.getByRole('option', { name: 'Clear selection' }).click();
  }
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const [saved] = await findMatters(page, { matterNumber: number });
  expect(saved).toMatchObject({
    clientCompanyId: null,
    leadId: null,
    opportunityId: null,
  });
});

test('linking a matter to a lead or an opportunity keeps the client it has and fills an empty one', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const suffix = Date.now();
  const companyA = await createRecord(page, 'crmCompanies/create', {
    name: `Alpha ${suffix}`,
  });
  const contactA = await createRecord(page, 'crmContacts/create', {
    companyId: companyA,
    firstName: 'Ada',
    lastName: `Alpha ${suffix}`,
  });
  const companyB = await createRecord(page, 'crmCompanies/create', {
    name: `Beta ${suffix}`,
  });
  const contactB = await createRecord(page, 'crmContacts/create', {
    companyId: companyB,
    firstName: 'Bogdan',
    lastName: `Beta ${suffix}`,
  });
  const leadTitle = `Lead ${suffix}`;
  const leadId = await createRecord(page, 'crmLeads/create', {
    title: leadTitle,
    companyId: companyA,
    contactId: contactA,
    labels: [],
  });
  const opportunityTitle = `Opportunity ${suffix}`;
  const opportunityId = await createRecord(page, 'crmOpportunities/create', {
    title: opportunityTitle,
    companyId: companyB,
    contactId: contactB,
  });

  await openMatters(page);
  const number = `INH-${suffix}`;
  await page.getByRole('button', { name: 'New matter' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New matter' });
  await createDialog.getByLabel('Title').fill(`Inherited ${suffix}`);
  await createDialog.getByLabel('Matter number').fill(number);
  await createDialog.getByLabel('Lead').click();
  await page.getByRole('option', { name: leadTitle }).click();
  // An empty client is completed from the chosen lead.
  await expect(createDialog.getByLabel('Client organization')).toContainText(
    `Alpha ${suffix}`,
  );
  await expect(createDialog.getByLabel('Client person')).toContainText(
    `Ada Alpha ${suffix}`,
  );
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await searchMatters(page, number);
  await expect(
    page.getByRole('row').filter({ hasText: `Inherited ${suffix}` }),
  ).toContainText(`Alpha ${suffix}`);

  const [created] = await findMatters(page, { matterNumber: number });
  expect(created).toMatchObject({
    leadId,
    clientCompanyId: companyA,
    clientContactId: contactA,
    ownerId: expect.any(String),
    openedAt: expect.any(String),
  });

  // Changing the link does not replace the client the matter already owns.
  await page
    .getByRole('row')
    .filter({ hasText: `Inherited ${suffix}` })
    .getByRole('button', { name: `Actions for Inherited ${suffix}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit matter' });
  await editDialog.getByLabel('Opportunity').click();
  await page.getByRole('option', { name: opportunityTitle }).click();
  await expect(editDialog.getByLabel('Client organization')).toContainText(
    `Alpha ${suffix}`,
  );
  await editDialog.getByRole('button', { name: 'Save' }).click();
  await expect(editDialog).toBeHidden();
  const [edited] = await findMatters(page, { matterNumber: number });
  expect(edited).toMatchObject({
    opportunityId,
    clientCompanyId: companyA,
    clientContactId: contactA,
  });

  // A matter without a client inherits the opportunity's client.
  const emptyNumber = `EMPTY-${suffix}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Empty client ${suffix}`,
    matterNumber: emptyNumber,
  });
  await page.reload();
  await searchMatters(page, emptyNumber);
  await page
    .getByRole('row')
    .filter({ hasText: `Empty client ${suffix}` })
    .getByRole('button', { name: `Actions for Empty client ${suffix}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const emptyDialog = page.getByRole('dialog', { name: 'Edit matter' });
  await emptyDialog.getByLabel('Opportunity').click();
  await page.getByRole('option', { name: opportunityTitle }).click();
  await expect(emptyDialog.getByLabel('Client organization')).toContainText(
    `Beta ${suffix}`,
  );
  await emptyDialog.getByRole('button', { name: 'Save' }).click();
  await expect(emptyDialog).toBeHidden();
  const [inherited] = await findMatters(page, { matterNumber: emptyNumber });
  expect(inherited).toMatchObject({
    opportunityId,
    clientCompanyId: companyB,
    clientContactId: contactB,
  });
  await capture(page, 'matters-client-inheritance');
});

test('editing a closed matter keeps its closed date, and only a status change sets it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const token = `CLOSED-${Date.now()}`;
  const closedAt = '2026-01-02T03:04:05.000Z';
  const id = await createRecord(page, 'crmMatters/create', {
    title: `Closed ${token}`,
    matterNumber: token,
  });
  await postApi(page, 'crmMatters/updateOne', {
    filter: { id },
    values: { status: 'closed', closedAt },
  });
  const closedTime = (record: Record<string, unknown>): number =>
    new Date(String(record.closedAt)).getTime();
  const [closed] = await findMatters(page, { matterNumber: token });
  expect(closed.status).toBe('closed');
  expect(closedTime(closed)).toBe(new Date(closedAt).getTime());

  await openMatters(page);
  await page.waitForLoadState('networkidle');
  await searchMatters(page, token);
  const row = page.getByRole('row').filter({ hasText: token });
  const openEdit = async (title: string): Promise<void> => {
    await row.getByRole('button', { name: `Actions for ${title}` }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
  };
  const dialog = page.getByRole('dialog', { name: 'Edit matter' });

  // An ordinary edit of a closed matter keeps the date it was closed.
  await openEdit(`Closed ${token}`);
  await dialog.getByLabel('Title').fill(`Renamed ${token}`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText(`Renamed ${token}`);
  await expect(row).toContainText('Closed');
  await page.waitForLoadState('networkidle');
  const [renamed] = await findMatters(page, { matterNumber: token });
  expect(renamed.title).toBe(`Renamed ${token}`);
  expect(closedTime(renamed)).toBe(new Date(closedAt).getTime());

  // Reopening clears the date.
  await openEdit(`Renamed ${token}`);
  await dialog.getByLabel('Status').click();
  await page.getByRole('option', { name: 'Open' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Open');
  await page.waitForLoadState('networkidle');
  const [reopened] = await findMatters(page, { matterNumber: token });
  expect(reopened.status).toBe('open');
  expect(reopened.closedAt ?? null).toBeNull();

  // Closing it again stamps a fresh date.
  await openEdit(`Renamed ${token}`);
  await dialog.getByLabel('Status').click();
  await page.getByRole('option', { name: 'Closed' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Closed');
  await page.waitForLoadState('networkidle');
  const [reclosed] = await findMatters(page, { matterNumber: token });
  expect(reclosed.status).toBe('closed');
  expect(reclosed.closedAt).toEqual(expect.any(String));
  expect(closedTime(reclosed)).not.toBe(new Date(closedAt).getTime());
});

test('the list searches, filters and explains an empty result', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const token = `FILTER-${Date.now()}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Pending ${token}`,
    matterNumber: `${token}-P`,
    status: 'pending',
  });
  await createRecord(page, 'crmMatters/create', {
    title: `Open ${token}`,
    matterNumber: `${token}-O`,
    status: 'open',
  });
  await openMatters(page);

  await page.getByLabel('Search matters').fill(token);
  await expect(
    page.getByRole('row').filter({ hasText: `${token}-P` }),
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: `${token}-O` }),
  ).toBeVisible();

  await page.getByLabel('Search matters').fill(`${token}-P`);
  await expect(
    page.getByRole('row').filter({ hasText: `${token}-P` }),
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: `${token}-O` }),
  ).toBeHidden();

  await page.getByLabel('Search matters').fill('no-such-matter-anywhere');
  await expect(page.getByText('No results').first()).toBeVisible();
  await capture(page, 'matters-no-results');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByLabel('Search matters').fill(token);
  await page.locator('#crm-matters-status-filter').click();
  await page.getByRole('option', { name: 'Pending' }).click();
  await expect(
    page.getByRole('row').filter({ hasText: `${token}-P` }),
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: `${token}-O` }),
  ).toBeHidden();
});

test('the list shows loading, a failed read with retry, and recovers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const token = `STATE-${Date.now()}`;
  await createRecord(page, 'crmMatters/create', {
    title: `State ${token}`,
    matterNumber: token,
  });

  let releaseLoad!: () => void;
  const loadGate = new Promise<void>((resolve) => {
    releaseLoad = resolve;
  });
  let loadHandled!: () => void;
  const loadFinished = new Promise<void>((resolve) => {
    loadHandled = resolve;
  });
  await page.route('**/crmMatters/findMany', async (route) => {
    await loadGate;
    try {
      await route.continue();
    } finally {
      loadHandled();
    }
  });
  await page.goto(new URL('crm/matters', appRoot).toString());
  await expect(page.getByText('Loading').first()).toBeVisible();
  releaseLoad();
  await loadFinished;
  await page.unroute('**/crmMatters/findMany');
  await expect(page.getByRole('row').filter({ hasText: token })).toBeVisible();
  await searchMatters(page, token);
  await expect(page.getByRole('row').filter({ hasText: token })).toBeVisible();

  await page.route('**/crmMatters/findMany', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ errors: [{ message: 'Injected failure' }] }),
    }),
  );
  await page.reload();
  await expect(page.getByText('Unable to load list')).toBeVisible();
  await capture(page, 'matters-load-failed');
  await page.unroute('**/crmMatters/findMany');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('row').filter({ hasText: token })).toBeVisible();
  await searchMatters(page, token);
  await expect(page.getByRole('row').filter({ hasText: token })).toBeVisible();
});

test('the preview shows related-data loading, error and retry states', async ({
  page,
}) => {
  await signIn(page);
  const token = `PREVIEW-STATE-${Date.now()}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Preview state ${token}`,
    matterNumber: token,
  });

  let releaseLoad!: () => void;
  const loadGate = new Promise<void>((resolve) => {
    releaseLoad = resolve;
  });
  let failRead = true;
  await page.route('**/crmCompanies/findMany', async (route) => {
    if (failRead) {
      await loadGate;
      failRead = false;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ errors: [{ message: 'Injected failure' }] }),
      });
      return;
    }
    await route.continue();
  });

  await openMatters(page);
  const row = page.getByRole('row').filter({ hasText: token });
  await row
    .getByRole('button', { name: `Actions for Preview state ${token}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const dialog = page.getByRole('dialog', { name: `Preview state ${token}` });
  await expect(dialog.getByRole('status')).toContainText(
    'Loading client and link options…',
  );
  releaseLoad();
  await expect(
    dialog.getByText('Some client or link options could not be loaded.'),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(
    dialog.getByText('Some client or link options could not be loaded.'),
  ).toBeHidden();
  await page.unroute('**/crmCompanies/findMany');
});

test('a phone gets cards and every row action works by touch', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const token = `PHONE-${Date.now()}`;
  await createRecord(page, 'crmMatters/create', {
    title: `Phone ${token}`,
    matterNumber: token,
  });
  await openMatters(page);
  await expect(
    page.locator('[data-slot="data-table-card"]').first(),
  ).toBeVisible();
  await page.waitForLoadState('networkidle');
  await searchMatters(page, token);
  const card = page
    .locator('[data-slot="data-table-card"]')
    .filter({ hasText: token });
  await expect(card).toBeVisible();
  const overflows = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(overflows).toBe(false);
  await card.getByRole('button', { name: `Actions for Phone ${token}` }).tap();
  await page.getByRole('menuitem', { name: 'View' }).tap();
  const detail = page.getByRole('dialog', { name: `Phone ${token}` });
  await expect(detail.getByText('Open', { exact: true })).toBeVisible();
  await expect(detail.getByText('Owner')).toBeVisible();
  await expect(detail.getByText('Opened')).toBeVisible();
  await capture(page, 'matters-phone-detail');
  await detail.getByRole('button', { name: 'Cancel' }).tap();
  await card.getByRole('button', { name: `Actions for Phone ${token}` }).tap();
  await page.getByRole('menuitem', { name: 'Edit' }).tap();
  await expect(page.getByRole('dialog', { name: 'Edit matter' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Edit matter' })).toBeHidden();
  await capture(page, 'matters-phone-cards');
});

test('the page works in the dark theme and from the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.addInitScript(() => {
    localStorage.setItem('nocobase:main:theme:color-scheme', 'dark');
  });
  await openMatters(page);
  await expect(page.locator('html')).toHaveClass(/dark/);
  await capture(page, 'matters-dark');
  await page.getByRole('button', { name: 'New matter' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'New matter' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'New matter' })).toBeHidden();
});
