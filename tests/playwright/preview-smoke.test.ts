/// <reference lib="dom" />
import { expect, test, type Page, type Response } from '@playwright/test';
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
 * 2. the CRM shell and its module routes render without application server
 *    errors;
 * 3. the preview API stores a company and a contact person and reads them back.
 *
 * The preview gateway can briefly answer 502 while an App wakes or sheds load,
 * so route loads retry transient failures before treating them as a defect.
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

async function gotoWithRetry(page: Page, url: string): Promise<Response> {
  let response: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    response = await page.goto(url);
    if (response?.status() === 200) {
      return response;
    }
    await page.waitForTimeout(2_000);
  }
  expect(
    response?.status(),
    `${url} should answer 200 after transient retries`,
  ).toBe(200);
  return response as Response;
}

type ServerError = {
  failure?: string;
  method: string;
  status: number;
  url: string;
};

function trackServerErrors(page: Page): {
  pageErrors: string[];
  serverErrors: Map<string, ServerError>;
} {
  const serverErrors = new Map<string, ServerError>();
  const pageErrors: string[] = [];
  page.on('response', (response) => {
    const resourceType = response.request().resourceType();
    const isApplicationRequest = ['document', 'fetch', 'xhr'].includes(
      resourceType,
    );
    const key = `${response.request().method()} ${response.url()}`;
    const status = response.status();
    if (isApplicationRequest && (status >= 500 || status === 429)) {
      serverErrors.set(key, {
        method: response.request().method(),
        status,
        url: response.url(),
      });
    } else if (response.ok()) {
      serverErrors.delete(key);
    }
  });
  page.on('requestfailed', (request) => {
    const resourceType = request.resourceType();
    const isApplicationRequest = ['document', 'fetch', 'xhr'].includes(
      resourceType,
    );
    const failure = request.failure()?.errorText;
    if (!isApplicationRequest || failure?.includes('ERR_ABORTED')) return;

    const method = request.method();
    const url = request.url();
    serverErrors.set(`${method} ${url}`, {
      failure: failure ?? 'network request failed',
      method,
      status: 0,
      url,
    });
  });
  page.on('pageerror', (error) => {
    if (!error.message.includes('ResizeObserver')) {
      pageErrors.push(`pageerror ${error.message}`);
    }
  });
  return { pageErrors, serverErrors };
}

async function retryTransientGetFailures(
  page: Page,
  serverErrors: Map<string, ServerError>,
): Promise<void> {
  for (const [key, error] of [...serverErrors]) {
    if (error.method !== 'GET') continue;

    let lastStatus = error.status;
    let lastFailure = error.failure;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        const response = await page.request.get(error.url, { timeout: 10_000 });
        lastStatus = response.status();
        lastFailure = undefined;
        if (response.ok()) {
          serverErrors.delete(key);
          break;
        }
        if (lastStatus < 500 && lastStatus !== 429) break;
      } catch (requestError) {
        lastFailure =
          requestError instanceof Error
            ? requestError.message
            : 'network request failed';
      }

      if (attempt < 5) await page.waitForTimeout(2_000);
    }

    if (serverErrors.has(key)) {
      serverErrors.set(key, {
        ...error,
        failure: lastFailure,
        status: lastStatus,
      });
    }
  }
}

test.describe.configure({ timeout: 300_000 });

test('preview smoke: administrator signs in and the CRM routes render', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { pageErrors, serverErrors } = trackServerErrors(page);

  await signIn(page);
  await expect(page).not.toHaveURL(/\/login$/);
  await expect(page.getByRole('navigation').first()).toBeVisible();

  await expect
    .poll(
      async () => {
        const health = await page.request.get(
          new URL('api/healthz', appRoot).toString(),
        );
        return health.status();
      },
      { timeout: 30_000, message: 'preview health endpoint should answer 200' },
    )
    .toBe(200);

  for (const route of CRM_ROUTES) {
    await gotoWithRetry(page, new URL(route, appRoot).toString());
    await page.waitForLoadState('domcontentloaded');
    await page
      .waitForLoadState('networkidle', { timeout: 5_000 })
      .catch(() => undefined);
    await expect(page.locator('#root, #app').first()).not.toBeEmpty();
    await expect(page).not.toHaveURL(/\/login$/);
  }

  await retryTransientGetFailures(page, serverErrors);
  expect(
    [...serverErrors.values()].map(
      (error) =>
        `${error.status || error.failure} ${error.method} ${error.url}`,
    ),
    'no persistent server or request failures',
  ).toEqual([]);
  expect(pageErrors, 'no uncaught page errors').toEqual([]);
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
