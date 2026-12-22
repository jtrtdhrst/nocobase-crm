/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Preview smoke suite.
 *
 * A PR preview App is a long-lived, production-built copy of the application
 * with sample data and no Vite dev server, so the full isolated-app suite in
 * `tests/playwright` (fresh SQLite database, fixture HTML pages served by the
 * dev server) cannot pass against it. This spec proves the deployed preview is
 * healthy without depending on seeded data, a fresh database or fixtures:
 *
 * 1. the public URL answers and the sign-in form authenticates the dedicated
 *    preview administrator through the UI;
 * 2. the CRM shell and its module routes render without server errors;
 * 3. the preview API stores a company and a contact person and reads them back.
 */

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to a deployed preview application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

const CRM_ROUTES = [
  'crm/leads',
  'crm/companies',
  'crm/contacts',
  'crm/opportunities',
  'crm/tasks',
  'crm/legal-deadlines',
];

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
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

function trackServerErrors(page: Page): string[] {
  const serverErrors: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 500) {
      serverErrors.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('pageerror', (error) => {
    if (!error.message.includes('ResizeObserver')) {
      serverErrors.push(`pageerror ${error.message}`);
    }
  });
  return serverErrors;
}

test.describe.configure({ timeout: 300_000 });

test('preview smoke: administrator signs in and the CRM routes render', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const serverErrors = trackServerErrors(page);

  await signIn(page);
  await expect(page).not.toHaveURL(/\/login$/);
  await expect(page.locator('#root, #app').first()).not.toBeEmpty();

  const info = await page.request.get(
    new URL('api/app:getInfo', appRoot).toString(),
  );
  expect(info.ok()).toBe(true);

  for (const route of CRM_ROUTES) {
    const response = await page.goto(new URL(route, appRoot).toString());
    expect(response?.status(), `${route} should answer 200`).toBe(200);
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#root, #app').first()).not.toBeEmpty();
    await expect(page).not.toHaveURL(/\/login$/);
  }

  expect(serverErrors, 'no 5xx responses or uncaught page errors').toEqual([]);
});

test('preview smoke: the API stores a company and a contact person', async ({
  page,
}) => {
  await signIn(page);

  const suffix = randomUUID().slice(0, 8);
  const companyName = `Preview smoke company ${suffix}`;

  const companyResponse = await postApi(page, 'crmCompanies/create', {
    name: companyName,
  });
  expect(companyResponse.ok()).toBe(true);
  const companyBody = (await companyResponse.json()) as {
    data?: { record?: { id?: string }; id?: string };
  };
  const companyId = companyBody.data?.record?.id ?? companyBody.data?.id;
  expect(companyId, 'created company id').toBeTruthy();

  const contactResponse = await postApi(page, 'crmContacts/create', {
    companyId,
    firstName: 'Preview',
    lastName: `Smoke ${suffix}`,
  });
  expect(contactResponse.ok()).toBe(true);

  const companies = await postApi(page, 'crmCompanies/findMany', {
    filter: { name: companyName },
  });
  expect(companies.ok()).toBe(true);
  const companyRows = (
    (await companies.json()) as {
      data: Array<{ id: string; name?: string }>;
    }
  ).data;
  const stored = companyRows.find((row) => row.id === companyId);
  expect(stored, 'company is readable through findMany').toBeTruthy();

  const contacts = await postApi(page, 'crmContacts/findMany', {
    filter: { companyId },
  });
  expect(contacts.ok()).toBe(true);
  const contactRows = ((await contacts.json()) as { data: unknown[] }).data;
  expect(
    contactRows.length,
    'contact is readable through findMany',
  ).toBeGreaterThan(0);
});
