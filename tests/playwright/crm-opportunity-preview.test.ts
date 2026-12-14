/// <reference lib="dom" />
import { DEFAULT_ADMIN_CREDENTIALS } from '@nocobase/app-plugin-authentication/testing';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const applicationUrl = process.env.APP_URL?.replace(/\/$/, '');
test.skip(!applicationUrl, 'Set APP_URL to the running application entry.');

function appPath(pathname: string): string {
  return `${applicationUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function apiPath(pathname: string): string {
  return appPath(`/api${pathname.startsWith('/') ? pathname : `/${pathname}`}`);
}

function apiOrigin(): string {
  if (!applicationUrl) {
    throw new Error('APP_URL must be set for CRM preview browser tests.');
  }
  return new URL(applicationUrl).origin;
}

async function signIn(
  page: Page,
  credentials: { readonly username: string; readonly password: string },
): Promise<void> {
  await page.goto(appPath('/login'));
  await page.getByLabel('Username or email').fill(credentials.username);
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(credentials.password);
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

async function createOpportunity(
  page: Page,
  title: string,
): Promise<{
  companyName: string;
  contactName: string;
  id: string;
  ownerName: string;
}> {
  const companyName = `Northwind ${randomUUID().slice(0, 8)}`;
  const companyResponse = await page
    .context()
    .request.post(apiPath('/crmCompanies/create'), {
      headers: { origin: apiOrigin() },
      data: {
        name: companyName,
        industry: 'Manufacturing',
        email: 'sales@northwind.example',
        phone: '+1 206 555 0123',
      },
    });
  expect(companyResponse.status()).toBe(200);
  const companyId = responseId(await companyResponse.json());

  const contactName = `Morgan ${randomUUID().slice(0, 6)}`;
  const contactResponse = await page
    .context()
    .request.post(apiPath('/crmContacts/create'), {
      headers: { origin: apiOrigin() },
      data: {
        companyId,
        firstName: contactName.split(' ')[0],
        lastName: contactName.split(' ')[1],
        email: 'morgan@northwind.example',
        phone: '+1 425 555 0199',
        title: 'Commercial Director',
      },
    });
  expect(contactResponse.status()).toBe(200);
  const contactId = responseId(await contactResponse.json());

  const opportunityResponse = await page
    .context()
    .request.post(apiPath('/crmOpportunities/create'), {
      headers: { origin: apiOrigin() },
      data: {
        title,
        companyId,
        contactId,
        amountCents: 825000,
        currency: 'USD',
      },
    });
  expect(opportunityResponse.status()).toBe(200);
  const opportunityBody = await opportunityResponse.json();
  const opportunityData = (opportunityBody as { data: unknown }).data as {
    ownerId?: string;
    record?: { ownerId?: string };
  };
  const ownerId = opportunityData.record?.ownerId ?? opportunityData.ownerId;
  if (typeof ownerId !== 'string')
    throw new Error('The CRM API did not return an opportunity owner id.');
  const ownerResponse = await page
    .context()
    .request.get(apiPath(`/users/${encodeURIComponent(ownerId)}`));
  expect(ownerResponse.status()).toBe(200);
  const ownerBody = (await ownerResponse.json()) as {
    data: { name: string };
  };
  return {
    companyName,
    contactName,
    id: responseId(opportunityBody),
    ownerName: ownerBody.data.name,
  };
}

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.CRM_EVIDENCE_DIR;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await page.getByRole('dialog').screenshot({
    path: path.join(directory, `${name}.png`),
  });
}

test('previews opportunity data from list and Kanban, persists activity and keeps history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, DEFAULT_ADMIN_CREDENTIALS);
  const title = `Strategic renewal ${randomUUID().slice(0, 8)}`;
  const opportunity = await createOpportunity(page, title);

  await page.goto(appPath('/crm/opportunities'));
  await page.getByRole('link', { name: title, exact: true }).click();

  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: title })).toBeVisible();
  const preview = page.getByTestId('opportunity-preview');
  await expect(
    preview.getByText(opportunity.companyName, { exact: true }).first(),
  ).toBeVisible();
  await expect(
    preview.getByText(opportunity.contactName, { exact: true }).first(),
  ).toBeVisible();
  await expect(
    preview.getByText('morgan@northwind.example', { exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText('+1 425 555 0199', { exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText('+1 206 555 0123', { exact: true }),
  ).toBeVisible();
  await expect(preview.getByText('$8,250.00', { exact: true })).toBeVisible();
  await expect(
    preview.locator('aside').getByText(opportunity.ownerName, { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-testid=opportunity-history] li'),
  ).toHaveCount(1);

  const progression = page.getByTestId('opportunity-progress');
  await expect(progression).toHaveText('Advance to Qualified');
  await progression.click();
  await expect(page.getByTestId('opportunity-stage')).toHaveText('Qualified');
  await expect(
    page.locator('[data-testid=opportunity-history] li'),
  ).toHaveCount(2);
  await expect(
    page.locator('[data-testid=opportunity-history] li').nth(1),
  ).toContainText('Moved from New to Qualified.');

  await page.getByLabel('Activity').fill('Review the revised proposal');
  await page
    .getByLabel('Description')
    .fill('Confirm the updated commercial terms with Morgan.');
  const scheduledFor = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  await page.getByRole('button', { name: 'Date' }).click();
  await page
    .locator(`[data-day="${scheduledFor.toLocaleDateString('en-US')}"]`)
    .click();
  await page.getByLabel('Time').fill('16:30');
  await page.getByRole('button', { name: 'Add activity' }).click();
  await expect(
    page
      .getByTestId('opportunity-history')
      .getByText('Activity: Review the revised proposal'),
  ).toBeVisible();
  await expect(
    page
      .getByTestId('opportunity-history')
      .getByText('Confirm the updated commercial terms with Morgan.'),
  ).toBeVisible();
  const focus = page.getByRole('region', { name: 'Focus' });
  await expect(focus.getByText('Review the revised proposal')).toBeVisible();
  await expect(focus.getByText(/^Scheduled for /)).toBeVisible();
  await expect(
    page.getByTestId('opportunity-history').locator('li'),
  ).toHaveCount(3);

  await page.reload();
  const reloadedDrawer = page.getByRole('dialog');
  await expect(
    reloadedDrawer.getByRole('heading', { name: title }),
  ).toBeVisible();
  await expect(
    reloadedDrawer
      .getByTestId('opportunity-history')
      .getByText('Activity: Review the revised proposal'),
  ).toBeVisible();
  await expect(
    reloadedDrawer.getByText('Review the revised proposal', { exact: true }),
  ).toBeVisible();
  await capture(page, 'opportunity-preview-desktop-en');

  await reloadedDrawer.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(new RegExp('/crm/opportunities/?$'));
  await expect(
    page.getByRole('link', { name: title, exact: true }),
  ).toBeVisible();
  await page.mouse.move(200, 400);
  await expect(
    page.getByRole('button', { name: 'Open account menu' }),
  ).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('tab', { name: 'Kanban' }).click();
  const card = page.locator(`[data-opportunity-id="${opportunity.id}"]`);
  await card.getByRole('button', { name: 'View' }).click();
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: title }),
  ).toBeVisible();
  await expect(
    page
      .getByTestId('opportunity-history')
      .getByText('Review the revised proposal'),
  ).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.mouse.move(200, 400);
  await expect(page.getByRole('tab', { name: 'Kanban' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByRole('button', { name: 'View' }).click();
  await expect(page.getByTestId('opportunity-preview')).toBeVisible();
  const viewportHasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(viewportHasOverflow).toBe(false);
  await capture(page, 'opportunity-preview-phone-en');
  await page
    .getByTestId('opportunity-history')
    .getByText('Activity: Review the revised proposal')
    .scrollIntoViewIfNeeded();
  await capture(page, 'opportunity-preview-phone-activity-en');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.mouse.move(200, 400);
  await expect(page.getByRole('tab', { name: 'Kanban' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('shows a permission denial in the opportunity preview', async ({
  browser,
  page,
}) => {
  await signIn(page, DEFAULT_ADMIN_CREDENTIALS);
  const opportunity = await createOpportunity(
    page,
    `Restricted renewal ${randomUUID().slice(0, 8)}`,
  );
  const username = `crmdenied${randomUUID().slice(0, 8)}`;
  const userResponse = await page.context().request.post(apiPath('/users'), {
    headers: {
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      origin: apiOrigin(),
    },
    data: {
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'CRM-Preview-123!',
      roleScopes: { app: ['member'] },
    },
  });
  expect(userResponse.status()).toBe(201);

  const deniedContext = await newBrowserContext(browser);
  try {
    const deniedPage = await deniedContext.newPage();
    await signIn(deniedPage, {
      username,
      password: 'CRM-Preview-123!',
    });
    const deniedResponse = await deniedContext.request.get(
      apiPath(`/crmOpportunities/${encodeURIComponent(opportunity.id)}/view`),
    );
    expect(deniedResponse.status()).toBe(403);
    await deniedPage.goto(
      appPath(
        `/crm/opportunities/${encodeURIComponent(opportunity.id)}/drawer`,
      ),
    );
    await expect(
      deniedPage.getByText('Your role cannot view this opportunity.'),
    ).toBeVisible();
  } finally {
    await deniedContext.close();
  }
});

async function newBrowserContext(browser: Browser) {
  return browser.newContext({ locale: 'en-US' });
}
