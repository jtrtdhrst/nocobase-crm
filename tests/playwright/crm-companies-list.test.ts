/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

// Runs against an isolated application: `pnpm test:e2e:app` starts a fresh
// SQLite database on a free port and passes APP_URL, APP_USERNAME and
// APP_PASSWORD. The CRM screens are driven as a signed-in administrator.
const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
// The phone part of the flow taps its controls, as a touch screen does.
test.use({ hasTouch: true });

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';
const screenshotDirectory = process.env.CRM_E2E_SCREENSHOT_DIR;

async function captureAcceptanceScreenshot(
  page: Page,
  filename: string,
): Promise<void> {
  if (!screenshotDirectory) return;
  await mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({
    path: join(screenshotDirectory, filename),
    fullPage: true,
    animations: 'disabled',
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function createCompany(
  page: Page,
  values: { name: string; industry: string },
): Promise<void> {
  const response = await page.request.post(
    new URL('api/crmCompanies/create', appRoot).toString(),
    {
      data: values,
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(response.ok()).toBe(true);
}

async function createContact(
  page: Page,
  values: { companyId: string; firstName: string; lastName: string },
): Promise<string> {
  const response = await page.request.post(
    new URL('api/crmContacts/create', appRoot).toString(),
    {
      data: values,
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const body = (await response.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id, 'created contact id').toBeTruthy();
  return id as string;
}

test('companies list: search, industry filter, registry filter, phone cards, preview and the legacy queue', async ({
  page,
}) => {
  // The dev server compiles each page on first visit; keep the timeout above
  // the per-action timeouts while the list and dialogs load.
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const suffix = Date.now();
  const acme = `Acme ${suffix}`;
  const beta = `Beta ${suffix}`;
  await createCompany(page, { name: acme, industry: 'Construction' });
  await createCompany(page, { name: beta, industry: 'Software' });
  const acmeRows = await page.request.post(
    new URL('api/crmCompanies/findMany', appRoot).toString(),
    {
      data: { filter: { name: acme }, limit: 1 },
      headers: { origin: applicationOrigin },
    },
  );
  expect(acmeRows.ok()).toBe(true);
  const acmeCompanyId = (
    (await acmeRows.json()) as { data: Array<{ id: string }> }
  ).data[0]?.id;
  expect(acmeCompanyId).toBeTruthy();
  const acmeContactId = await createContact(page, {
    companyId: acmeCompanyId!,
    firstName: 'Alex',
    lastName: `Client ${suffix}`,
  });
  const lead = await page.request.post(
    new URL('api/crmLeads/create', appRoot).toString(),
    {
      data: {
        title: `Company list lead ${suffix}`,
        companyId: acmeCompanyId,
        contactId: acmeContactId,
      },
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(lead.ok(), await lead.text()).toBe(true);

  await page.goto(new URL('crm/companies', appRoot).toString());
  await expect(page.getByRole('link', { name: acme })).toBeVisible();
  await expect(page.getByRole('link', { name: beta })).toBeVisible();
  await captureAcceptanceScreenshot(page, 'companies-1440-light.png');

  // Search narrows the list to the matching company.
  await page.getByLabel('Search companies').fill(acme);
  await expect(page.getByRole('link', { name: acme })).toBeVisible();
  await expect(page.getByRole('link', { name: beta })).toHaveCount(0);
  await page.getByLabel('Search companies').fill('');

  // The search box works from the keyboard alone.
  await page.getByLabel('Search companies').focus();
  await page.keyboard.type(beta);
  await expect(page.getByRole('link', { name: beta })).toBeVisible();
  await expect(page.getByRole('link', { name: acme })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('link', { name: acme })).toBeVisible();

  // The same content renders in the dark colour scheme.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.getByRole('link', { name: acme })).toBeVisible();
  await captureAcceptanceScreenshot(page, 'companies-1440-dark.png');
  await page.emulateMedia({ colorScheme: 'light' });

  // The industry filter offers the industries the rows carry.
  await page.locator('#crm-companies-industry-filter').click();
  await page.getByRole('option', { name: 'Construction', exact: true }).click();
  await expect(page.getByRole('link', { name: acme })).toBeVisible();
  await expect(page.getByRole('link', { name: beta })).toHaveCount(0);

  // Neither test company has a NIP, so "With NIP" is an honest empty result
  // and "Without NIP" brings them back.
  await page.locator('#crm-companies-registry-filter').click();
  await page.getByRole('option', { name: 'With NIP' }).click();
  await expect(page.getByText('No company matches the filters.')).toBeVisible();
  await page.locator('#crm-companies-registry-filter').click();
  await page.getByRole('option', { name: 'Without NIP' }).click();
  await expect(page.getByRole('link', { name: acme })).toBeVisible();

  // The quick preview carries people and client relationships, never a
  // company email.
  await page.getByRole('button', { name: `Actions for ${acme}` }).click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const preview = page.getByRole('dialog', { name: acme });
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Contact persons')).toBeVisible();
  await expect(preview.getByText('Client relationships')).toBeVisible();
  const clientRelationships = preview.getByRole('region', {
    name: 'Client relationships',
  });
  await expect(
    clientRelationships.getByRole('link', { name: `Alex Client ${suffix}` }),
  ).toBeVisible();
  await expect(preview.getByText('Email', { exact: true })).toHaveCount(0);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toBeHidden();

  // The administrative legacy email queue is visible to this administrator
  // and shows its empty state; an ordinary role has no such grant.
  await expect(page.getByText('Legacy company emails')).toBeVisible();
  await expect(
    page.getByText('No legacy company email is waiting for a decision.'),
  ).toBeVisible();

  // On a phone the same rows are cards with the row actions as touch targets.
  await page.setViewportSize({ width: 390, height: 844 });
  const cards = page.locator('[data-slot="data-table-card"]');
  await expect(cards.first()).toBeVisible();
  await captureAcceptanceScreenshot(page, 'companies-390-touch.png');
  const cardActions = cards
    .first()
    .getByRole('button', { name: /Actions for/ });
  await expect(cardActions).toBeVisible();
  await cardActions.tap();
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeHidden();
});

test('companies list: sorting and pagination of the filtered rows', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const prefix = `Paged ${Date.now()}`;
  const names = Array.from(
    { length: 12 },
    (_, index) => `${prefix} ${String(index + 1).padStart(2, '0')}`,
  );
  for (const name of names) {
    await createCompany(page, { name, industry: 'Software' });
  }

  await page.goto(new URL('crm/companies', appRoot).toString());
  await page.getByLabel('Search companies').fill(prefix);
  const links = page.getByRole('link', { name: new RegExp(`^${prefix}`) });

  // The default page size is ten: the first page shows ten rows, the second two.
  await expect(links).toHaveCount(10);
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Go to next page' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(links).toHaveCount(2);
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Go to previous page' }).click();
  await expect(page).toHaveURL(/page=1/);
  await expect(links).toHaveCount(10);

  // A column header sorts the rows and the choice stays in the address.
  await page.getByRole('button', { name: 'Name', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Desc' }).click();
  await expect(page).toHaveURL(/sort=name/);
  await expect(page).toHaveURL(/order=desc/);
  await expect(links).toHaveText([...names].reverse().slice(0, 10));

  await page.getByRole('button', { name: 'Name', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Asc' }).click();
  await expect(page).toHaveURL(/order=asc/);
  await expect(links).toHaveText(names.slice(0, 10));
});
