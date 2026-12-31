/// <reference lib="dom" />
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';

// Runs against an isolated application: `pnpm test:e2e:app` starts a fresh
// SQLite database and passes APP_URL, APP_USERNAME, APP_PASSWORD and the
// database file. The legacy queue is technical - the application exposes only
// list and resolve routes for it - so a pending row is seeded straight into
// the disposable database, exactly as the server test does.
const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
const databaseFile = process.env.E2E_DATABASE_FILE;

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
  });
}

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

async function createCompany(page: Page, name: string): Promise<string> {
  const created = await postApi(page, 'crmCompanies/create', { name });
  expect(created.ok(), await created.text()).toBe(true);
  const rows = await postApi(page, 'crmCompanies/findMany', {
    filter: { name },
  });
  expect(rows.ok()).toBe(true);
  const company = (
    (await rows.json()) as { data: Array<{ id: string; name?: string }> }
  ).data.find((row) => row.name === name);
  expect(company, `company ${name}`).toBeTruthy();
  return company!.id;
}

async function createContact(
  page: Page,
  values: { companyId: string; firstName: string; lastName: string },
): Promise<string> {
  const created = await postApi(page, 'crmContacts/create', values);
  expect(created.ok(), await created.text()).toBe(true);
  const body = (await created.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id, 'created contact id').toBeTruthy();
  return id as string;
}

/** A pending legacy row, as the removed company email column left it. */
function seedReview(values: {
  companyId: string;
  companyName: string;
  legacyEmail: string;
}): string {
  return seedReviews([values])[0]!;
}

function seedReviews(
  values: readonly {
    companyId: string;
    companyName: string;
    legacyEmail: string;
    status?: 'pending' | 'outdated';
  }[],
): string[] {
  if (!databaseFile) throw new Error('E2E_DATABASE_FILE is not set.');
  const ids = values.map(() => randomUUID());
  const database = new DatabaseSync(databaseFile);
  try {
    database.exec('PRAGMA busy_timeout = 15000');
    const insert = database.prepare(
      `INSERT INTO crm_company_email_migration_review
         (id, company_id, company_name, legacy_email, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    values.forEach((value, index) => {
      insert.run(
        ids[index],
        value.companyId,
        value.companyName,
        value.legacyEmail,
        value.status ?? 'pending',
        new Date(Date.now() + index).toISOString(),
      );
    });
  } finally {
    database.close();
  }
  return ids;
}

function reviewRow(page: Page, legacyEmail: string) {
  return page.locator('li[data-review-id]').filter({ hasText: legacyEmail });
}

test('the legacy queue is hidden from a role without the migration grant', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('crm/companies', appRoot).toString());
  // The administrator holds the grant, so the queue renders for them.
  await expect(page.getByText('Legacy company emails')).toBeVisible();

  const username = `e2ereview${Date.now()}`;
  const password = 'E2E-review-123!';
  const user = await postApi(page, 'users', {
    name: username,
    username,
    email: `${username}@example.test`,
    password,
    roleScopes: { app: ['member'] },
  });
  expect(user.status(), await user.text()).toBe(201);

  const context = await browser.newContext();
  try {
    const memberPage = await context.newPage();
    await signIn(memberPage, username, password);
    await memberPage.goto(new URL('crm/companies', appRoot).toString());
    await expect(
      memberPage.getByRole('heading', { name: 'Companies' }),
    ).toBeVisible();
    // No migration grant: the panel never renders and its API refuses.
    await expect(memberPage.getByText('Legacy company emails')).toHaveCount(0);
    const refused = await memberPage.request.get(
      new URL('api/crmCompanyEmailMigrationReview/list', appRoot).toString(),
      { headers: { origin: applicationOrigin } },
    );
    expect(refused.status()).toBe(403);
  } finally {
    await context.close();
  }
});

test('a legacy address is assigned to a person and keeps its decision trail', async ({
  page,
}) => {
  test.skip(
    !databaseFile,
    'Set E2E_DATABASE_FILE (pnpm test:e2e:app provides it).',
  );
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const suffix = Date.now();
  const companyName = `Legacy company ${suffix}`;
  const companyId = await createCompany(page, companyName);
  const person = `Legacy Owner ${suffix}`;
  const contactId = await createContact(page, {
    companyId,
    firstName: 'Legacy',
    lastName: `Owner ${suffix}`,
  });
  const legacyEmail = `legacy.${suffix}@example.test`;
  const note = `Assigned to the current owner ${suffix}`;
  seedReview({ companyId, companyName, legacyEmail });

  await page.goto(new URL('crm/companies', appRoot).toString());
  const row = reviewRow(page, legacyEmail);
  await expect(row).toBeVisible();
  await expect(row.getByText('Waiting', { exact: true })).toBeVisible();

  await row.getByLabel('Decision note').fill(note);
  await row.getByLabel('Contact person').click();
  await page.getByRole('option', { name: person }).click();
  await row.getByRole('button', { name: 'Assign to person' }).click();

  // The decision trail shows the person, the moment and the note.
  await expect(row.getByText('Assigned', { exact: true })).toBeVisible();
  await expect(row.getByText('Assigned to:')).toBeVisible();
  await expect(row.getByText(person)).toBeVisible();
  await expect(row.getByText('Decided:')).toBeVisible();
  await expect(row.getByText('Note:')).toBeVisible();
  await expect(row.getByText(note)).toBeVisible();

  // The address became the person's email, and the trail survives a reload.
  const contacts = await postApi(page, 'crmContacts/findMany', {});
  expect(contacts.ok()).toBe(true);
  const stored = (
    (await contacts.json()) as {
      data: Array<{ id: string; email?: string | null }>;
    }
  ).data.find((contact) => contact.id === contactId);
  expect(stored?.email).toBe(legacyEmail);
  await page.reload();
  const reloaded = reviewRow(page, legacyEmail);
  await expect(reloaded.getByText('Assigned', { exact: true })).toBeVisible();
  await expect(reloaded.getByText(note)).toBeVisible();
});

test('an unused address is marked outdated with its note, and the filter follows the status', async ({
  page,
}) => {
  test.skip(
    !databaseFile,
    'Set E2E_DATABASE_FILE (pnpm test:e2e:app provides it).',
  );
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const suffix = Date.now();
  const companyName = `Outdated company ${suffix}`;
  const companyId = await createCompany(page, companyName);
  const legacyEmail = `outdated.${suffix}@example.test`;
  const note = `The mailbox no longer exists ${suffix}`;
  seedReview({ companyId, companyName, legacyEmail });

  await page.goto(new URL('crm/companies', appRoot).toString());
  const row = reviewRow(page, legacyEmail);
  await expect(row).toBeVisible();
  await row.getByLabel('Decision note').fill(note);
  await row.getByRole('button', { name: 'Mark outdated' }).click();

  await expect(row.getByText('Outdated', { exact: true })).toBeVisible();
  await expect(row.getByText('Decided:')).toBeVisible();
  await expect(row.getByText(note)).toBeVisible();

  // The status filter separates decided rows from ones still waiting.
  await page.getByLabel('Review status').click();
  await page.getByRole('option', { name: 'Decided' }).click();
  await expect(row).toBeVisible();
  await page.getByLabel('Review status').click();
  await page.getByRole('option', { name: 'Waiting' }).click();
  await expect(row).toHaveCount(0);
});

test('the legacy queue counts and shows entries after the first 100', async ({
  page,
}) => {
  test.skip(
    !databaseFile,
    'Set E2E_DATABASE_FILE (pnpm test:e2e:app provides it).',
  );
  test.setTimeout(300_000);
  await signIn(page);
  const suffix = Date.now();
  const companyName = `Large queue company ${suffix}`;
  const companyId = await createCompany(page, companyName);
  const entries = Array.from({ length: 105 }, (_, index) => ({
    companyId,
    companyName,
    legacyEmail: `legacy.${suffix}.${String(index + 1).padStart(3, '0')}@example.test`,
    ...(index >= 103 ? { status: 'outdated' as const } : {}),
  }));
  seedReviews(entries);

  await page.goto(new URL('crm/companies', appRoot).toString());
  await expect(page.getByText('103 waiting')).toBeVisible();
  // Earlier specs leave resolved rows in the shared disposable database, so
  // count only this uniquely named batch instead of every queue row.
  const seededRows = page
    .locator('li[data-review-id]')
    .filter({ hasText: companyName });
  await expect(seededRows).toHaveCount(105);
  await expect(reviewRow(page, entries[104]!.legacyEmail)).toBeVisible();

  // Both the status filter and the waiting count include records after row 100.
  await page.getByLabel('Review status').click();
  await page.getByRole('option', { name: 'Decided' }).click();
  await expect(seededRows).toHaveCount(2);
  await expect(reviewRow(page, entries[104]!.legacyEmail)).toBeVisible();
  await captureAcceptanceScreenshot(
    page,
    'legacy-email-queue-1440-filtered.png',
  );

  await page.getByLabel('Review status').click();
  await page.getByRole('option', { name: 'Waiting' }).click();
  await expect(page.getByText('103 waiting')).toBeVisible();
  await expect(seededRows).toHaveCount(103);
});
