/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
// The flow crosses several pages and dialogs on a dev server that compiles on demand.
test.describe.configure({ timeout: 300_000 });

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const appBasePath = new URL(appRoot).pathname.replace(/^\/+|\/+$/gu, '');
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';
const evidenceDirectory = process.env.CRM_CONTACTS_EVIDENCE;

test.use({ hasTouch: true });

async function capture(page: Page, name: string): Promise<void> {
  if (!evidenceDirectory) return;
  mkdirSync(evidenceDirectory, { recursive: true });
  await page.screenshot({
    path: path.join(evidenceDirectory, `${name}.png`),
    fullPage: true,
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function postApi(page: Page, endpoint: string, data: unknown) {
  return page.request.post(new URL(`api/${endpoint}`, appRoot).toString(), {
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

interface ContactRow {
  readonly id: string;
  readonly companyId?: string | null;
  readonly firstName: string;
  readonly lastName: string;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly title?: string | null;
}

async function createCompany(page: Page, name: string): Promise<string> {
  const response = await postApi(page, 'crmCompanies/create', { name });
  const body = (await response.json()) as {
    data?: { id?: string; record?: { id?: string } };
  };
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  const id = body.data?.record?.id ?? body.data?.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createContact(
  page: Page,
  values: Record<string, unknown>,
): Promise<void> {
  const response = await postApi(page, 'crmContacts/create', values);
  expect(response.ok(), await response.text()).toBe(true);
}

function setTheme(page: Page, mode: 'light' | 'dark'): Promise<void> {
  return page.evaluate(
    ({ base, nextMode }) => {
      const scope = base ? encodeURIComponent(base) : '%2F';
      localStorage.setItem(`nocobase:${scope}:theme:color-scheme`, nextMode);
    },
    { base: appBasePath, nextMode: mode },
  );
}

test('contacts list, create, edit, preview and phone cards keep the person data intact', async ({
  page,
}) => {
  const suffix = Date.now();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);

  const companyA = `Acme Contacts ${suffix}`;
  const companyB = `Beta Contacts ${suffix}`;
  const companyAId = await createCompany(page, companyA);
  const companyBId = await createCompany(page, companyB);
  const personA = {
    companyId: companyAId,
    firstName: 'Anna',
    lastName: 'Kowalska',
    email: `anna.${suffix}@example.test`,
    phone: '+48 500 100 200',
    title: 'Dyrektor',
  };
  const personB = {
    firstName: 'Jan',
    lastName: 'Nowak',
    email: `jan.${suffix}@example.test`,
  };
  await createContact(page, personA);
  await createContact(page, personB);
  const savedIndividual = (await apiRows<ContactRow>(page, 'crmContacts')).find(
    (contact) => contact.email === personB.email,
  );
  expect(savedIndividual).toBeTruthy();
  expect(savedIndividual?.companyId).toBeFalsy();
  // Enough additional people for the list's second page.
  for (let index = 1; index <= 9; index += 1) {
    await createContact(page, {
      firstName: `Osoba ${index}`,
      lastName: 'Strona',
      email: `osoba.${index}.${suffix}@example.test`,
    });
  }

  await page.goto(new URL('crm/contacts', appRoot).toString());
  await expect(
    page.getByRole('heading', { name: 'Contacts', level: 1 }),
  ).toBeVisible();
  const rowA = page.getByRole('row').filter({ hasText: 'Anna Kowalska' });
  const rowB = page.getByRole('row').filter({ hasText: 'Jan Nowak' });
  const search = page.getByRole('searchbox', { name: /Search people/u });
  await search.fill('Anna Kowalska');
  await expect(rowA).toBeVisible();
  await expect(rowA).toContainText(companyA);
  await search.fill(personB.email);
  await expect(rowB).toBeVisible();
  await expect(rowB).toContainText('Individual client');
  await expect(rowB).not.toContainText('No company (private person)');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await search.fill(personA.email);
  await expect(rowA).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await capture(page, 'contacts-list-desktop-light');

  // Search matches a company name as well as a person's name and email.
  await search.fill(companyA);
  await expect(rowA).toBeVisible();
  await expect(rowB).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // The company filter offers real companies and the individual-client case.
  await page.getByRole('combobox', { name: 'Company' }).click();
  await page.getByRole('option', { name: companyA }).click();
  await expect(rowA).toBeVisible();
  await expect(rowB).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Company' }).click();
  await page.getByRole('option', { name: 'Individual client' }).click();
  await expect(rowB).toBeVisible();
  await expect(rowA).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // Create: required fields, a field error, a request error and then success.
  await page.getByRole('button', { name: 'New contact' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New contact' });
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(createDialog.getByText('This field is required.')).toHaveCount(
    2,
  );
  await createDialog.getByLabel('First name').fill('Ewa');
  await createDialog.getByLabel('Last name').fill('Zielinska');
  await createDialog.getByLabel('Email').fill('not-an-email');
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    createDialog.getByText('Enter a valid email address.'),
  ).toBeVisible();
  await capture(page, 'contacts-create-field-error');

  const newEmail = `ewa.${suffix}@example.test`;
  await createDialog.getByLabel('Email').fill(newEmail);
  await createDialog.getByLabel('Phone').fill('+48 600 700 800');
  await createDialog.getByLabel('Job title').fill('Konsultant');
  await page.route('**/api/crmContacts/create', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: 'forced failure' } }),
    }),
  );
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    createDialog.getByText(
      'The contact could not be created. Please try again.',
    ),
  ).toBeVisible();
  await expect(createDialog).toBeVisible();
  await capture(page, 'contacts-create-request-error');
  await page.unroute('**/api/crmContacts/create');
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(createDialog).toBeHidden();
  // The new person may land on a later page; search brings the record into view.
  await search.fill(newEmail);
  const rowEwa = page.getByRole('row').filter({ hasText: 'Ewa Zielinska' });
  await expect(rowEwa).toContainText('Individual client');
  await expect(rowEwa).toContainText(newEmail);
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // Edit: changing the company never rewrites the person's email.
  await search.fill(personA.email);
  await expect(rowA).toBeVisible();
  await rowA.getByRole('button', { name: 'Actions for Anna Kowalska' }).click();
  const editAction = page.getByRole('menuitem', { name: 'Edit' });
  await expect(editAction).toBeVisible();
  await editAction.press('Enter');
  const editDialog = page.getByRole('dialog', { name: 'Edit contact' });
  await expect(editDialog.getByLabel('Email')).toHaveValue(personA.email);
  await editDialog.getByRole('combobox', { name: 'Company' }).click();
  await page.getByRole('option', { name: companyB }).click();
  await expect(editDialog.getByLabel('Email')).toHaveValue(personA.email);
  await capture(page, 'contacts-edit-company-keeps-email');
  await editDialog.getByRole('button', { name: 'Save' }).click();
  await expect(editDialog).toBeHidden();
  await expect(rowA).toContainText(companyB);
  const saved = (await apiRows<ContactRow>(page, 'crmContacts')).find(
    (contact) => contact.email === personA.email,
  );
  expect(saved?.companyId).toBe(companyBId);
  expect(saved?.email).toBe(personA.email);

  // Preview shows the contact data, the company and the Customer 360 entry.
  await rowA.getByRole('button', { name: 'Actions for Anna Kowalska' }).click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const preview = page.getByRole('dialog', { name: 'Anna Kowalska' });
  await expect(preview.getByText(personA.email)).toBeVisible();
  await expect(preview.getByText(personA.phone)).toBeVisible();
  await expect(preview.getByText(personA.title)).toBeVisible();
  await expect(preview.getByText(companyB)).toBeVisible();
  await expect(
    preview.getByRole('button', { name: 'Open Customer 360' }),
  ).toHaveAttribute('href', /\/crm\/customers\/contact\//u);
  await capture(page, 'contacts-preview');
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toBeHidden();

  // Pagination stays in the URL.
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Go to next page' }).click();
  await expect(page).toHaveURL(/[?&]page=2(?:&|$)/u);
  await page.getByRole('button', { name: 'Go to first page' }).click();
  // Keep the intended contact visible when the mobile card view loads.
  await search.fill(personA.email);
  await expect(rowA).toBeVisible();

  // Phone: cards, touch actions, sort and the filter sheet, in dark mode.
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/u);
  await expect(
    page.getByRole('heading', { name: 'Contacts', level: 1 }),
  ).toBeVisible();
  const cards = page.locator('[data-slot="data-table-card"]');
  await expect(cards.first()).toBeVisible();
  const cardAction = page.getByRole('button', {
    name: 'Actions for Anna Kowalska',
  });
  await expect(cardAction).toBeVisible();
  await cardAction.scrollIntoViewIfNeeded();
  const cardActionBounds = await cardAction.boundingBox();
  expect(cardActionBounds).not.toBeNull();
  await page.touchscreen.tap(
    cardActionBounds!.x + cardActionBounds!.width / 2,
    cardActionBounds!.y + cardActionBounds!.height / 2,
  );
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sort' }).click();
  await expect(page.getByText('Sort by')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByText('Company', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await capture(page, 'contacts-phone-cards-dark');

  // The same phone layout in light mode.
  await setTheme(page, 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/light/u);
  await expect(cards.first()).toBeVisible();
  await capture(page, 'contacts-phone-cards-light');

  // Desktop in dark mode.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setTheme(page, 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/u);
  await expect(
    page.getByRole('heading', { name: 'Contacts', level: 1 }),
  ).toBeVisible();
  await capture(page, 'contacts-list-desktop-dark');

  // Keyboard: a row action opens and closes without a pointer.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setTheme(page, 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/light/u);
  const keyboardAction = page.getByRole('button', {
    name: 'Actions for Anna Kowalska',
  });
  await keyboardAction.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeHidden();
});
