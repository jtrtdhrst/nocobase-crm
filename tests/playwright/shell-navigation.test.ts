/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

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

/** Leaves any field the page may have focused, so the digit reaches the shell like a plain key press. */
async function pressShortcut(page: Page, key: string): Promise<void> {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await page.keyboard.press(key);
}

async function createContact(
  page: Page,
): Promise<{ readonly id: string; readonly name: string }> {
  const lastName = `Shell ${Date.now()}`;
  const response = await page.request.post(
    new URL('api/crmContacts/create', appRoot).toString(),
    {
      data: { firstName: 'Mobile', lastName },
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    data?: { id?: string; record?: { id?: string } };
  };
  const id = body.data?.record?.id ?? body.data?.id;
  expect(id).toBeTruthy();
  return { id: id!, name: `Mobile ${lastName}` };
}

test('the phone navigation sheet carries the shortcut badges and closes on a chosen page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);

  const toggle = page.getByRole('button', { name: 'Open navigation' });
  await expect(toggle).toBeVisible();
  const sheet = page.getByRole('dialog', { name: 'Application navigation' });
  await expect(sheet).toBeHidden();

  await toggle.click();
  await expect(sheet).toBeVisible();
  // The sheet shows the same digits as the expanded sidebar, with 2 absent because Inbox is a view.
  await expect(
    sheet.locator('[aria-keyshortcuts="4"]').filter({ hasText: 'Companies' }),
  ).toBeVisible();
  await expect(sheet.locator('[aria-keyshortcuts="2"]')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'More' })).toHaveAttribute(
    'aria-keyshortcuts',
    '9',
  );

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  await toggle.click();
  await sheet.getByRole('link', { name: 'Leads' }).click();
  await expect(page).toHaveURL(/\/crm\/leads(?:[?#]|$)/);
  await expect(sheet).toBeHidden();

  // Shortcuts stay active with the sheet closed on a phone.
  await pressShortcut(page, '4');
  await expect(page).toHaveURL(/\/crm\/companies(?:[?#]|$)/);
});

test('a phone returns from a detail page and an overlay through the shell', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);

  const contact = await createContact(page);
  await page.goto(
    new URL(
      `crm/customers/contact/${encodeURIComponent(contact.id)}`,
      appRoot,
    ).toString(),
  );
  // `page.goto` waits for the document, not the route's dynamic component or
  // its customer read. Prove the detail itself rendered before checking its
  // app-provided parent breadcrumb.
  await expect(
    page.getByRole('heading', { name: contact.name, exact: true }),
  ).toBeVisible();
  const back = page.getByRole('link', { name: 'Back to Contacts' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(new URL('crm/contacts', appRoot).toString());
  await expect(
    page.getByRole('heading', { name: 'Contacts', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: contact.name, exact: true }),
  ).toBeVisible();

  // A route dialog opened by its URL returns to its parent page on Escape.
  await page.goto(new URL('crm/leads/new', appRoot).toString());
  const dialog = page.getByRole('dialog', { name: 'New lead' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/crm\/leads(?:[?#]|$)/);
});
