/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

// The phone layout is also checked by touch, not only by a narrow window.
test.use({ hasTouch: true });

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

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

async function apiRows<T>(page: Page, repository: string): Promise<T[]> {
  const response = await page.request.post(
    new URL(`api/${repository}/findMany`, appRoot).toString(),
    { data: {}, headers: { origin: applicationOrigin } },
  );
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { data: T[] }).data;
}

interface CreatedBody {
  data: { id?: string; record?: { id?: string } };
}

function createdIdOf(body: CreatedBody): string {
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

/** The page never scrolls sideways: at 1440 and at 390 every card fits. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

/** Switches the theme the way the appearance settings store it. */
async function setTheme(page: Page, mode: 'light' | 'dark'): Promise<void> {
  await page.evaluate((theme) => {
    const scope = location.pathname.split('/').filter(Boolean)[0] ?? '';
    localStorage.setItem(
      `nocobase:${encodeURIComponent(scope)}:theme:color-scheme`,
      theme,
    );
  }, mode);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(new RegExp(mode));
}

/** Tabs from the page start until the named control owns the focus. */
async function tabTo(page: Page, name: string): Promise<void> {
  for (let press = 0; press < 150; press += 1) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      return (element?.getAttribute('aria-label') ?? element?.textContent ?? '')
        .trim()
        .replace(/\s+/gu, ' ');
    });
    if (focused.startsWith(name)) return;
  }
  throw new Error(`Could not reach “${name}” with Tab`);
}

async function createCompanyWithPeople(
  page: Page,
): Promise<{ companyId: string; companyName: string }> {
  const stamp = Date.now();
  const companyName = `PM40 company ${stamp}`;
  const company = await postApi(page, 'crmCompanies/create', {
    name: companyName,
    address: 'ul. Testowa 1, Warszawa',
  });
  expect(company.ok()).toBe(true);
  const companyId = createdIdOf((await company.json()) as CreatedBody);
  for (const person of [
    {
      firstName: 'Anna',
      lastName: `Nowak ${stamp}`,
      email: `anna.${stamp}@example.test`,
      phone: '+48 501 111 222',
      title: 'Director',
    },
    {
      firstName: 'Piotr',
      lastName: `Zieliński ${stamp}`,
      email: `piotr.${stamp}@example.test`,
      phone: '+48 601 333 444',
      title: 'Lawyer',
    },
  ]) {
    const created = await postApi(page, 'crmContacts/create', {
      ...person,
      companyId,
    });
    expect(created.ok()).toBe(true);
  }
  return { companyId, companyName };
}

function profileUrl(companyId: string): string {
  return new URL(
    `crm/customers/company/${encodeURIComponent(companyId)}`,
    appRoot,
  ).toString();
}

test('Customer 360: people and their emails, every section, and the project sequence', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const { companyId } = await createCompanyWithPeople(page);
  await page.goto(profileUrl(companyId));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // The company carries people, each linked to their own profile, and their
  // own email addresses; it has no email address of its own.
  const people = page
    .getByRole('link', { name: /Anna Nowak|Piotr Zieliński/u })
    .locator('xpath=ancestor::li[1]');
  await expect(people).toHaveCount(2);
  await expect(
    page.getByRole('link', { name: /anna\.\d+@example\.test/u }),
  ).toHaveAttribute('href', /^mailto:anna\./u);
  await expect(
    page.getByRole('link', { name: /piotr\.\d+@example\.test/u }),
  ).toHaveAttribute('href', /^mailto:piotr\./u);
  await expect(page.getByText('Email', { exact: true })).toHaveCount(0);

  // Every card of the profile is rendered with its own state.
  for (const heading of [
    'Company and contact person',
    'Relationship timeline',
    'Sales opportunities',
    'Delivery projects',
    'Lead history',
    'Tasks and meetings',
    'Emails',
    'Attachments',
    'Notes, decisions and arrangements',
    'Legal matters',
    'Recent decisions and activities',
  ]) {
    await expect(
      page.getByText(heading, { exact: true }).first(),
    ).toBeVisible();
  }

  // Without a won opportunity the project action is disabled and explains the
  // sequence it waits for.
  await expect(
    page.getByRole('button', { name: 'Create project' }),
  ).toBeDisabled();
  await expect(
    page.getByText(/Lead → Opportunity → Won → Project/u),
  ).toBeVisible();

  // Winning an opportunity opens its delivery project, which the profile lists.
  const opportunityTitle = `PM40 won ${Date.now()}`;
  const opportunityResponse = await postApi(page, 'crmOpportunities/create', {
    title: opportunityTitle,
    companyId,
    amountCents: 250000,
  });
  expect(opportunityResponse.ok()).toBe(true);
  const opportunities = await apiRows<{
    id: string;
    title: string;
    lifecycleVersion: number;
  }>(page, 'crmOpportunities');
  const opportunity = opportunities.find(
    (row) => row.title === opportunityTitle,
  );
  expect(opportunity).toBeTruthy();
  let version = opportunity!.lifecycleVersion;
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const fired = await postApi(
      page,
      `crmOpportunities/${encodeURIComponent(opportunity!.id)}/fire`,
      { transition, expectVersion: version },
    );
    const body = (await fired.json()) as {
      data: { version?: number; record?: { lifecycleVersion?: number } };
    };
    expect(fired.ok(), JSON.stringify(body)).toBe(true);
    version =
      body.data.version ?? body.data.record?.lifecycleVersion ?? version + 1;
  }
  await page.reload();
  const projectCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'Delivery projects' });
  const projectLink = projectCard.getByRole('link', { name: opportunityTitle });
  await expect(projectLink).toBeVisible();
  await expect(projectLink).toHaveAttribute('href', /\/crm\/projects\//u);
  await expect(
    page.getByRole('button', { name: 'Create project' }),
  ).toBeEnabled();

  // Projects created from an opportunity owned by one of the company's people
  // still belong in the company's delivery list.
  const contacts = await apiRows<{
    id: string;
    companyId: string | null;
  }>(page, 'crmContacts');
  const companyContact = contacts.find(
    (contact) => contact.companyId === companyId,
  );
  expect(companyContact).toBeTruthy();
  const contactOpportunityTitle = `PM40 contact won ${Date.now()}`;
  const contactOpportunityResponse = await postApi(
    page,
    'crmOpportunities/create',
    {
      title: contactOpportunityTitle,
      contactId: companyContact!.id,
      amountCents: 320000,
    },
  );
  expect(contactOpportunityResponse.ok()).toBe(true);
  const contactOpportunityRows = await apiRows<{
    id: string;
    title: string;
    lifecycleVersion: number;
  }>(page, 'crmOpportunities');
  const contactOpportunity = contactOpportunityRows.find(
    (row) => row.title === contactOpportunityTitle,
  );
  expect(contactOpportunity).toBeTruthy();
  let contactVersion = contactOpportunity!.lifecycleVersion;
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const fired = await postApi(
      page,
      `crmOpportunities/${encodeURIComponent(contactOpportunity!.id)}/fire`,
      { transition, expectVersion: contactVersion },
    );
    const body = (await fired.json()) as {
      data: { version?: number; record?: { lifecycleVersion?: number } };
    };
    expect(fired.ok(), JSON.stringify(body)).toBe(true);
    contactVersion =
      body.data.version ??
      body.data.record?.lifecycleVersion ??
      contactVersion + 1;
  }
  const linkedProjectResponse = await postApi(
    page,
    `crmOpportunities/${encodeURIComponent(contactOpportunity!.id)}/create-project`,
    {},
  );
  expect(linkedProjectResponse.ok()).toBe(true);
  await page.reload();
  await expect(
    page
      .locator('[data-slot="card"]')
      .filter({ hasText: 'Delivery projects' })
      .getByRole('link', { name: contactOpportunityTitle }),
  ).toBeVisible();

  // Both relationship actions keep the existing company and won-project
  // context when they open their destination.
  await page.getByRole('button', { name: 'Create lead' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/crm/leads/new\\?companyId=${encodeURIComponent(companyId)}`),
  );
  await page.goto(profileUrl(companyId));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Create project' }).click();
  const projectDialog = page.getByRole('dialog', { name: 'Create project' });
  await expect(projectDialog).toBeVisible();
  await projectDialog
    .getByRole('combobox', { name: 'Won opportunity' })
    .click();
  await page.getByRole('option', { name: opportunityTitle }).click();
  await projectDialog.getByRole('button', { name: 'Open project' }).click();
  await expect(page).toHaveURL(/\/crm\/projects\/[^/]+$/u);
});

test('Customer 360: contact errors stay errors, and project errors stay local', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await signIn(page);
  const { companyId } = await createCompanyWithPeople(page);
  let profileFailed = false;
  await page.route('**/api/crmCustomers/company/*/360', async (route) => {
    if (!profileFailed) {
      profileFailed = true;
      await route.fulfill({ status: 503, body: 'temporarily unavailable' });
      return;
    }
    await route.continue();
  });
  await page.goto(profileUrl(companyId));
  const peopleSection = page.locator('section[aria-labelledby^="contacts-"]');
  await expect(
    peopleSection.getByText('Contact persons could not be loaded.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    peopleSection.getByText('No contact person is recorded yet.'),
  ).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('customer-360-contact-read-error.png'),
    fullPage: true,
  });
  await peopleSection.getByRole('button', { name: 'Retry' }).click();
  await expect(
    page.getByRole('link', { name: /anna\.\d+@example\.test/u }),
  ).toBeVisible();

  let projectsFailed = false;
  await page.route('**/api/crmProjects/list', async (route) => {
    if (!projectsFailed) {
      projectsFailed = true;
      await route.fulfill({ status: 503, body: 'temporarily unavailable' });
      return;
    }
    await route.continue();
  });
  await page.reload();
  const projectCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'Delivery projects' });
  await expect(
    projectCard.getByText('This section could not be loaded.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    projectCard.getByText('No delivery projects for this customer.'),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: /anna\.\d+@example\.test/u }),
  ).toBeVisible();
  await projectCard.getByRole('button', { name: 'Retry' }).click();
  await expect(
    projectCard.getByText('No delivery projects for this customer.'),
  ).toBeVisible();

  await page.route('**/api/crmCustomers/contact/*/360', async (route) => {
    await route.fulfill({ status: 503, body: 'temporarily unavailable' });
  });
  await page.getByRole('link', { name: /Anna Nowak/u }).click();
  await expect(page).toHaveURL(/\/crm\/customers\/contact\//u);
  await expect(
    page
      .getByText('This section could not be loaded.', { exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /PM40 company/u }),
  ).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('customer-360-contact-route-read-error.png'),
    fullPage: true,
  });
});

test('Customer 360: 1440 and 390, light and dark, keyboard, note and record drawer', async ({
  page,
}, testInfo) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const { companyId } = await createCompanyWithPeople(page);
  await page.goto(profileUrl(companyId));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // Both viewports in both themes, each without sideways scrolling.
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    // The reload re-reads the profile; screenshot the rendered page, not a blank one.
    await expect(page.getByRole('link', { name: /Anna Nowak/u })).toBeVisible();
    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await expectNoSidewaysScroll(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `customer-360-${viewport.width}-${theme}.png`,
        ),
        fullPage: true,
      });
    }
  }

  // On the phone layout the actions answer a touch, not only a mouse.
  await page.getByRole('button', { name: 'Add note' }).tap();
  const touchDialog = page.getByRole('dialog', { name: 'Add note' });
  await expect(touchDialog).toBeVisible();
  await touchDialog.getByRole('button', { name: 'Cancel' }).tap();
  await expect(touchDialog).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 1000 });

  // The page works from the keyboard: reach the note action, open it, and
  // Escape returns to the trigger.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await tabTo(page, 'Add note');
  await page.keyboard.press('Enter');
  const noteDialog = page.getByRole('dialog', { name: 'Add note' });
  await expect(noteDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(noteDialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add note' })).toBeFocused();

  // Add a person through the relationship form; the new record is linked to
  // this company and its email belongs to the person.
  await page.getByRole('button', { name: 'Add contact person' }).click();
  const contactDialog = page.getByRole('dialog', {
    name: 'Add contact person',
  });
  await contactDialog.getByLabel('First name').fill('Ewa');
  await contactDialog.getByLabel('Last name').fill('Testowa');
  await contactDialog.getByLabel('Email').fill('ewa.testowa@example.test');
  await contactDialog.getByRole('button', { name: 'Create' }).click();
  await expect(
    page.getByRole('link', { name: 'ewa.testowa@example.test' }),
  ).toHaveAttribute('href', 'mailto:ewa.testowa@example.test');

  // A note saved through the form appears in the profile.
  const noteTitle = `PM40 note ${Date.now()}`;
  await page.getByRole('button', { name: 'Add note' }).click();
  await noteDialog.getByLabel('Title').fill(noteTitle);
  await noteDialog.getByRole('button', { name: 'Create' }).click();
  const noteLink = page.getByRole('link', { name: noteTitle }).first();
  await expect(noteLink).toBeVisible();

  // The related record opens in the drawer over the profile and can be deleted.
  await noteLink.click();
  await expect(page).toHaveURL(/\/record\/note\//u);
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText(noteTitle).first()).toBeVisible();
  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(page).not.toHaveURL(/\/record\/note\//u);
  await expect(page.getByRole('link', { name: noteTitle })).toHaveCount(0);

  // A small uploaded file appears in the attachments section after the
  // attachment form closes itself on a successful upload.
  await page.getByRole('button', { name: 'Upload attachment' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Upload attachment' }),
  ).toBeVisible();
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page
    .getByRole('dialog', { name: 'Upload attachment' })
    .locator('[data-slot="file-upload-field"] button')
    .click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'customer-contract.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Customer 360 attachment E2E'),
  });
  await expect(
    page.getByRole('link', { name: 'customer-contract.txt', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Upload attachment' }).click();
  const validationDialog = page.getByRole('dialog', {
    name: 'Upload attachment',
  });
  await expect(validationDialog).toBeVisible();
  const oversizedFileChooserPromise = page.waitForEvent('filechooser');
  await validationDialog
    .locator('[data-slot="file-upload-field"] button')
    .click();
  const oversizedFileChooser = await oversizedFileChooserPromise;
  await oversizedFileChooser.setFiles({
    name: 'oversized-contract.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(20 * 1024 * 1024 + 1),
  });
  await expect(
    validationDialog.getByText('File exceeds the maximum size.', {
      exact: true,
    }),
  ).toBeVisible();
});
