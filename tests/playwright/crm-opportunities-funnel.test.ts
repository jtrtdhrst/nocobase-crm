/// <reference lib="dom" />
import { DEFAULT_ADMIN_CREDENTIALS } from '@nocobase/app-plugin-authentication/testing';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL?.replace(/\/$/, '');
test.skip(!applicationUrl, 'Set APP_URL to the running application entry.');
const adminCredentials =
  process.env.E2E_USERNAME && process.env.E2E_PASSWORD
    ? {
        username: process.env.E2E_USERNAME,
        password: process.env.E2E_PASSWORD,
      }
    : process.env.APP_USERNAME && process.env.APP_PASSWORD
      ? {
          username: process.env.APP_USERNAME,
          password: process.env.APP_PASSWORD,
        }
      : DEFAULT_ADMIN_CREDENTIALS;

function appPath(pathname: string): string {
  if (!applicationUrl) throw new Error('APP_URL must be set.');
  return `${applicationUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function apiPath(pathname: string): string {
  return appPath(`/api${pathname.startsWith('/') ? pathname : `/${pathname}`}`);
}

function apiOrigin(): string {
  if (!applicationUrl) throw new Error('APP_URL must be set.');
  return new URL(applicationUrl).origin;
}

/** Headers for a CRM write: its origin and the required idempotency key. */
function writeHeaders(): Record<string, string> {
  return {
    origin: apiOrigin(),
    'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
  };
}

async function signIn(page: Page): Promise<void> {
  await page.goto(appPath('/login'));
  await page.getByLabel('Username or email').fill(adminCredentials.username);
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(adminCredentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Opportunities' })).toBeVisible();
}

function responseId(body: unknown): string {
  const data = (body as { data?: unknown } | null)?.data as
    { id?: unknown; record?: { id?: unknown } } | undefined;
  const id = data?.record?.id ?? data?.id;
  if (typeof id !== 'string')
    throw new Error('The CRM API did not return a record id.');
  return id;
}

async function createCompany(page: Page): Promise<{
  readonly id: string;
  readonly name: string;
}> {
  const name = `Northwind ${randomUUID().slice(0, 8)}`;
  const response = await page
    .context()
    .request.post(apiPath('/crmCompanies/create'), {
      headers: writeHeaders(),
      data: { name, industry: 'Manufacturing' },
    });
  expect(response.status()).toBe(200);
  return { id: responseId(await response.json()), name };
}

async function createOpportunity(
  page: Page,
  companyId: string,
  fields: {
    readonly title: string;
    readonly amountCents?: number;
    readonly currency?: string;
    readonly expectedCloseDate?: string;
  },
): Promise<string> {
  const response = await page
    .context()
    .request.post(apiPath('/crmOpportunities/create'), {
      headers: writeHeaders(),
      data: { companyId, ...fields },
    });
  expect(response.status()).toBe(200);
  return responseId(await response.json());
}

/** Drives the real lifecycle through the API, as the board's own actions do. */
async function fire(
  page: Page,
  opportunityId: string,
  transition: string,
): Promise<void> {
  const response = await page
    .context()
    .request.post(apiPath(`/crmOpportunities/${opportunityId}/fire`), {
      headers: writeHeaders(),
      data: { transition },
    });
  expect(response.status()).toBe(200);
}

async function driveTo(
  page: Page,
  opportunityId: string,
  stage: 'qualified' | 'proposal' | 'negotiation',
): Promise<void> {
  const transitions = ['qualify', 'propose', 'negotiate'] as const;
  const stages = ['qualified', 'proposal', 'negotiation'] as const;
  for (let index = 0; index <= stages.indexOf(stage); index += 1) {
    await fire(page, opportunityId, transitions[index]);
  }
}

async function addActivity(
  page: Page,
  opportunityId: string,
  subject: string,
  dueAt: string,
): Promise<void> {
  const response = await page
    .context()
    .request.post(apiPath(`/crmOpportunities/${opportunityId}/activities`), {
      headers: writeHeaders(),
      data: { subject, dueAt },
    });
  expect(response.status()).toBe(200);
}

function inColumn(page: Page, stage: string, opportunityId: string) {
  return page
    .getByRole('region', { name: stage })
    .locator(`[data-opportunity-id="${opportunityId}"]`);
}

test('keeps the funnel on active stages and advances a card with the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const company = await createCompany(page);
  const title = `Funnel deal ${randomUUID().slice(0, 8)}`;
  const id = await createOpportunity(page, company.id, {
    title,
    amountCents: 987654,
    currency: 'PLN',
    expectedCloseDate: '2030-01-15',
  });
  await addActivity(
    page,
    id,
    'Send pricing follow-up',
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  );

  await page.goto(appPath('/crm/opportunities'));
  await expect(page.getByTestId('opportunities-kanban')).toBeVisible();
  for (const stage of ['New', 'Qualified', 'Proposal', 'Negotiation']) {
    await expect(page.getByRole('region', { name: stage })).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Won' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Lost' })).toHaveCount(0);

  const card = inColumn(page, 'New', id);
  await expect(card).toContainText(title);
  await expect(card).toContainText(company.name);
  await expect(card).toContainText('PLN 9,876.54');
  await expect(
    card.locator('[data-activity-health="scheduled"]'),
  ).toBeVisible();
  await expect(page.getByTestId('stage-total-new')).toContainText('PLN');
  await expect(page.getByTestId('stage-count-new')).not.toHaveText('0');

  // The advance button is the keyboard alternative to dragging the card.
  const advance = card.getByRole('button', { name: 'Advance to Qualified' });
  await advance.focus();
  await expect(advance).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(inColumn(page, 'Qualified', id)).toBeVisible();
  await expect(inColumn(page, 'New', id)).toHaveCount(0);

  // The move went through the lifecycle and is stored, not just local state.
  await page.reload();
  await expect(inColumn(page, 'Qualified', id)).toBeVisible();
});

test('records Won and Lost as outcomes and keeps the outcome filter in the URL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const company = await createCompany(page);
  const wonTitle = `Won deal ${randomUUID().slice(0, 8)}`;
  const lostTitle = `Lost deal ${randomUUID().slice(0, 8)}`;
  const wonId = await createOpportunity(page, company.id, {
    title: wonTitle,
    amountCents: 500000,
    currency: 'PLN',
  });
  const lostId = await createOpportunity(page, company.id, {
    title: lostTitle,
    amountCents: 300000,
    currency: 'PLN',
  });
  await driveTo(page, wonId, 'negotiation');

  await page.goto(appPath('/crm/opportunities'));
  const wonCard = inColumn(page, 'Negotiation', wonId);
  await wonCard
    .getByRole('button', { name: `Actions for ${wonTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Mark as won' }).click();
  await expect(wonCard).toHaveCount(0);

  await page.getByRole('button', { name: /^Won \d+$/ }).click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('status') === 'won',
  );
  const wonSearch = page.getByRole('searchbox', {
    name: 'Search deals or companies',
  });
  await wonSearch.fill(wonTitle);
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === wonTitle);
  const wonRow = page.getByRole('row').filter({ hasText: wonTitle });
  await expect(wonRow).toBeVisible();
  await expect(wonRow.getByText('Won', { exact: true })).toBeVisible();

  // A reload keeps the same outcome filter and the same row.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Won \d+$/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page.getByRole('row').filter({ hasText: wonTitle }),
  ).toBeVisible();

  await page.getByRole('button', { name: /^Open \d+$/ }).click();
  await expect(
    page.getByRole('button', { name: /^Open \d+$/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page
    .getByRole('searchbox', { name: 'Search deals or companies' })
    .fill('');
  await expect(page).toHaveURL((url) => !url.searchParams.get('q'));
  await page.getByRole('tab', { name: 'Kanban' }).click();
  await expect(page.getByTestId('opportunities-kanban')).toBeVisible();
  const lostCard = inColumn(page, 'New', lostId);
  await lostCard
    .getByRole('button', { name: `Actions for ${lostTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Lose' }).click();
  await expect(lostCard).toHaveCount(0);
  await page.getByRole('button', { name: /^Lost \d+$/ }).click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('status') === 'lost',
  );
  await page
    .getByRole('searchbox', { name: 'Search deals or companies' })
    .fill(lostTitle);
  const lostRow = page.getByRole('row').filter({ hasText: lostTitle });
  await expect(lostRow).toBeVisible();
  await expect(lostRow.getByText('Lost', { exact: true })).toBeVisible();
});

test('keeps the filters and the view in the URL across reload and the drawer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const company = await createCompany(page);
  const title = `Url deal ${randomUUID().slice(0, 8)}`;
  const id = await createOpportunity(page, company.id, { title });
  await driveTo(page, id, 'proposal');

  await page.goto(appPath('/crm/opportunities'));
  await page.locator('#crm-opportunities-stage-filter').click();
  await page.getByRole('option', { name: 'Proposal' }).click();
  const search = page.getByRole('searchbox', {
    name: 'Search deals or companies',
  });
  await search.fill(title);
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === title);
  await page.getByRole('tab', { name: 'List' }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('stage') === 'proposal' &&
      url.searchParams.get('q') === title &&
      url.searchParams.get('view') === 'list',
  );

  await page.reload();
  await expect(page.locator('#crm-opportunities-stage-filter')).toContainText(
    'Proposal',
  );
  await expect(
    page.getByRole('searchbox', { name: 'Search deals or companies' }),
  ).toHaveValue(title);
  await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Opening a record and coming back keeps the same URL state.
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('stage') === 'proposal' &&
      url.searchParams.get('q') === title &&
      url.searchParams.get('view') === 'list',
  );
  await expect(page.locator('#crm-opportunities-stage-filter')).toContainText(
    'Proposal',
  );
});

test('creates and deletes an opportunity from the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const company = await createCompany(page);
  const title = `Created deal ${randomUUID().slice(0, 8)}`;
  await page.goto(appPath('/crm/opportunities'));
  await page.getByRole('button', { name: 'New opportunity' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Amount').fill('1500');
  await dialog.getByRole('combobox', { name: 'Company' }).click();
  await page.getByRole('option', { name: company.name }).click();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toHaveCount(0);

  const search = page.getByRole('searchbox', {
    name: 'Search deals or companies',
  });
  await search.fill(title);
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === title);
  const card = page.locator('[data-opportunity-id]').filter({ hasText: title });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: `Actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: 'Delete opportunity' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm.getByText(title)).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete opportunity' }).click();
  await expect(card).toHaveCount(0);
});

test('phone layout keeps the page inside the viewport and the board its own scroller', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const company = await createCompany(page);
  const title = `Phone deal ${randomUUID().slice(0, 8)}`;
  const id = await createOpportunity(page, company.id, {
    title,
    amountCents: 12345,
    currency: 'PLN',
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(appPath('/crm/opportunities'));
  const board = page.getByTestId('opportunities-kanban');
  await expect(board).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const boardScroll = await board.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(boardScroll.scrollWidth).toBeGreaterThan(boardScroll.clientWidth);

  // Touch has the same alternative to dragging: the card's advance button.
  await expect(
    inColumn(page, 'New', id).getByRole('button', {
      name: 'Advance to Qualified',
    }),
  ).toBeVisible();

  // Dark and light both render the board.
  for (const scheme of ['dark', 'light'] as const) {
    await page.evaluate((value) => {
      localStorage.setItem('nocobase:main:theme:color-scheme', value);
    }, scheme);
    await page.reload();
    await expect(board).toBeVisible();
    await expect(page.locator('html')).toHaveClass(new RegExp(scheme));
  }
});
