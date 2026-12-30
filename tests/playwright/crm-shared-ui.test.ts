/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
// The first page compile of a fresh dev server can take minutes on a loaded machine.
test.setTimeout(240_000);

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

async function heightOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  return box?.height ?? 0;
}

/** Waits out an opening animation, then checks the control's real height. */
async function expectTouchTarget(locator: Locator): Promise<void> {
  await expect
    .poll(async () => heightOf(locator), { timeout: 5_000 })
    .toBeGreaterThanOrEqual(32);
}

test('the shared form dialog validates, traps focus and returns it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('crm/contacts', appRoot).toString());
  await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible();

  const trigger = page.getByRole('button', { name: 'New contact' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'New contact' });
  await expect(dialog).toBeVisible();

  // Submitting an empty form marks the first missing required field and keeps
  // the request from starting.
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  const first = dialog.getByRole('textbox', { name: 'First name' });
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  await expect(first).toHaveAttribute('aria-required', 'true');

  // Tab and Shift+Tab wrap between the dialog's last and first controls
  // instead of reaching the page behind it.
  const close = dialog.getByRole('button', { name: 'Close' });
  await first.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();

  // Escape closes it and returns focus to the button that opened it.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('a server error in the dialog stays visible while a field is edited', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('crm/contacts', appRoot).toString());
  await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible();

  const createPath = '**/api/crmContacts/create';
  await page.route(createPath, (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({
        errors: [{ message: 'The server rejected the contact.' }],
      }),
    }),
  );

  await page.getByRole('button', { name: 'New contact' }).click();
  const dialog = page.getByRole('dialog', { name: 'New contact' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'First name' }).fill('Ada');
  await dialog.getByRole('textbox', { name: 'Last name' }).fill('Lovelace');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();

  // The failed request keeps the dialog open and shows its message.
  const alert = dialog.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('The request failed');
  await expect(alert).toContainText('The request failed. Please try again.');
  await expect(dialog).toBeVisible();

  // Editing a field does not hide the request error.
  await dialog.getByRole('textbox', { name: 'First name' }).fill('Ada Maria');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('The request failed. Please try again.');

  // The next attempt starts clean: the real request succeeds and closes it.
  await page.unroute(createPath);
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test.describe('a coarse pointer', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('keeps menus, tabs and fields at a 32px touch target in light and dark', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto(new URL('crm/opportunities', appRoot).toString());
    await expect(
      page.getByRole('heading', { name: 'Opportunities' }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
    ).toBe(true);
    expect(await hasHorizontalOverflow(page)).toBe(false);

    // A tab.
    await expectTouchTarget(page.getByRole('tab', { name: 'Kanban' }));

    // A filter control inside the phone's bottom filter sheet.
    await page.getByRole('button', { name: /^Filters/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet).toBeVisible();
    await expectTouchTarget(sheet.getByRole('combobox').first());
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // A menu row.
    await page.getByRole('button', { name: 'Open account menu' }).click();
    await expectTouchTarget(page.getByRole('menuitem').first());
    await page.keyboard.press('Escape');

    // A form field, in a dialog, on the narrow screen.
    await page.goto(new URL('crm/contacts', appRoot).toString());
    await page.getByRole('button', { name: 'New contact' }).click();
    const dialog = page.getByRole('dialog', { name: 'New contact' });
    await expect(dialog).toBeVisible();
    await expectTouchTarget(
      dialog.getByRole('textbox', { name: 'First name' }),
    );

    // The same screen in dark mode keeps its layout and touch targets.
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expectTouchTarget(
      dialog.getByRole('textbox', { name: 'First name' }),
    );
    expect(await hasHorizontalOverflow(page)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});
